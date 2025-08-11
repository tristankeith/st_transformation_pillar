from flask import Flask, render_template, request, jsonify, send_from_directory
from flask_socketio import SocketIO, emit
import asyncio
from engineio.async_drivers import threading
import threading as threadingX
import uuid
import re
import os
from typing import Dict
from sitemap_processor import SitemapProcessor
import secrets
from urllib.parse import urlparse
from engineio.async_drivers import gevent

app = Flask(__name__)
app.config['SECRET_KEY'] = f'{secrets.token_hex(16)}'
socketio = SocketIO(app, cors_allowed_origins="*", async_mode='threading')

# Store active jobs
active_jobs: Dict[str, Dict] = {}

def normalize_url(url: str) -> str:
    # Normalize URL to ensure it has proper protocol
    if not url:
        return url
    
    url = url.strip()
    
    url = url.rstrip('/')
    
    if not url.startswith(('http://', 'https://')):
        url = 'https://' + url #always add
    
    return url

def extract_root_url(url: str) -> str:
    # Extract root URL from a full URL.
    if not url:
        return url
    
    # Parse the URL to get the root
    parsed = urlparse(url)
    root_url = f"{parsed.scheme}://{parsed.netloc}"
    return root_url

class WebInterface:
    def __init__(self):
        self.processor = SitemapProcessor()

    async def process_university_async(self, job_id: str, university_name: str, university_url: str = None):
        try:
            # for multi processing
            processor = SitemapProcessor()
            
            # Initial status
            status_update = {
                'job_id': job_id,
                'university_name': university_name,
                'university_url': university_url,
                'status': 'processing',
                'progress': 0,
                'current_task': 'Starting analysis...',
                'results': [],
                'error': None
            }
            
            active_jobs[job_id] = status_update
            socketio.emit('job_update', status_update)
            
            result = await self._process_with_updates(processor, job_id, university_name, university_url) #always update
            
            # then finish
            active_jobs[job_id] = result
            socketio.emit('job_update', result)
            
        except Exception as e:
            error_result = {
                'job_id': job_id,
                'university_name': university_name,
                'status': 'error',
                'error': str(e),
                'progress': 0
            }
            active_jobs[job_id] = error_result
            socketio.emit('job_update', error_result)

    async def _process_with_updates(self, processor, job_id, university_name, university_url):
        self._emit_update(job_id, 'Finding university URL...', 10)
        
        if not university_url:
            discovered_url = await processor.find_university_url(university_name)
            
            # Update the university_url in active_jobs and emit the update
            if discovered_url and not discovered_url.startswith("Cannot find URL"):
                university_url = discovered_url
                active_jobs[job_id]['university_url'] = university_url
                self._emit_update(job_id, f'University URL found: {university_url}', 20)
            else:
                error_message = discovered_url if discovered_url else 'Could not find university URL'
                active_jobs[job_id]['university_url'] = error_message
                self._emit_update(job_id, f'URL Discovery Failed: {error_message}', 20)
                return self._create_error_result(job_id, university_name, error_message, error_message)
        else:
            self._emit_update(job_id, f'Using provided URL: {university_url}', 20)
        
        self._emit_update(job_id, 'Discovering sitemaps...', 30)
        
        processor.processed_sitemaps.clear()  # Reset for each university
        sitemaps = await processor.get_sitemaps(university_url)
        
        if not sitemaps:
            return self._create_error_result(job_id, university_name, 'No sitemaps found', university_url)
        
        self._emit_update(job_id, f'Found {len(sitemaps)} sitemap(s)', 40)
    
        self._emit_update(job_id, 'Parsing sitemaps...', 50)
        all_urls = []
        
        for i, sitemap in enumerate(sitemaps):
            self._emit_update(job_id, f'Parsing sitemap {i+1}/{len(sitemaps)}...', 50 + (i * 20 // len(sitemaps)))
            urls = await processor.parse_sitemap_urls(sitemap)
            all_urls.extend(urls)
        
        self._emit_update(job_id, f'Found {len(all_urls)} total URLs', 70)
        
        self._emit_update(job_id, 'Analyzing URLs for donation content...', 80)
        donation_results = await processor.analyze_urls(all_urls)
        
        # Create final result
        final_result = {
            'job_id': job_id,
            'university_name': university_name,
            'university_url': university_url,
            'status': 'completed',
            'progress': 100,
            'current_task': f'Analysis complete! Found {len(donation_results)} relevant URLs',
            'results': [
                {
                    'url': r.url,
                    'confidence': r.confidence,
                    'matched_keywords': r.matched_keywords
                }
                for r in donation_results
            ],
            'error': None,
            'total_urls_found': len(all_urls),
            'relevant_urls_found': len(donation_results)
        }
        
        return final_result

    def _emit_update(self, job_id, task, progress):
        # Emit progress - websocket
        if job_id in active_jobs:
            active_jobs[job_id]['current_task'] = task
            active_jobs[job_id]['progress'] = progress
            socketio.emit('job_update', active_jobs[job_id])

    def _create_error_result(self, job_id, university_name, error_message, university_url=None):
        return {
            'job_id': job_id,
            'university_name': university_name,
            'university_url': university_url,
            'status': 'error',
            'error': error_message,
            'progress': 0,
            'current_task': 'Error occurred',
            'results': []
        }

# Init
web_interface = WebInterface()

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/start_analysis', methods=['POST'])
def start_analysis():
    data = request.json
    university_name = data.get('university_name', '').strip() if data.get('university_name') else ''
    university_url = data.get('university_url')
    
    # Handle university URL properly
    if university_url:
        university_url = university_url.strip()
        if university_url:
            university_url = normalize_url(university_url)
        else:
            university_url = None
    else:
        university_url = None
    
    if not university_name:
        return jsonify({'error': 'University name is required'}), 400
    
    # Generate unique job ID
    job_id = str(uuid.uuid4())
    
    # Start processing in background
    def run_async():
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        loop.run_until_complete(
            web_interface.process_university_async(job_id, university_name, university_url)
        )
        loop.close()
    
    thread = threadingX.Thread(target=run_async)
    thread.daemon = True
    thread.start()
    
    return jsonify({'job_id': job_id, 'message': 'Analysis started'})

@app.route('/job_status/<job_id>')
def get_job_status(job_id):
    if job_id in active_jobs:
        return jsonify(active_jobs[job_id])
    else:
        return jsonify({'error': 'Job not found'}), 404

@app.route('/active_jobs')
def get_active_jobs():
    return jsonify(list(active_jobs.values()))

@app.route('/css/<path:filename>')
def serve_css(filename):
    """Serve CSS files from templates/css folder."""
    return send_from_directory(os.path.join(app.template_folder, 'css'), filename)

@app.route('/js/<path:filename>')
def serve_js(filename):
    """Serve JS files from templates/js folder."""
    return send_from_directory(os.path.join(app.template_folder, 'js'), filename)

@socketio.on('connect')
def handle_connect():
    emit('connected', {'message': 'Connected to server'})

@socketio.on('disconnect')
def handle_disconnect():
    print('Client disconnected')

if __name__ == '__main__':
    socketio.run(app, debug=True, host='0.0.0.0', port=5000)
