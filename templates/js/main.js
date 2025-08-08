//init
const socket = io();

let activeJobs = {};

socket.on('connect', function() {
    console.log('Connected to server');
});

socket.on('job_update', function(data) {
    updateJobDisplay(data);
});

document.getElementById('analysisForm').addEventListener('submit', async function(e) {
    e.preventDefault();
    
    const universityName = document.getElementById('universityName').value.trim();
    const universityUrl = document.getElementById('universityUrl').value.trim();
    
    if (!universityName) {
        alert('Please enter a university name');
        return;
    }
    
    const submitBtn = document.getElementById('submitBtn');
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Starting...';
    
    try {
        const response = await fetch('/start_analysis', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                university_name: universityName,
                university_url: universityUrl || null
            })
        });
        
        const result = await response.json();
        
        if (response.ok) {
            document.getElementById('analysisForm').reset();
            
            showToast('Analysis started successfully!', 'success');
        } else {
            throw new Error(result.error || 'Failed to start analysis');
        }
    } catch (error) {
        console.error('Error starting analysis:', error);
        showToast('Error starting analysis: ' + error.message, 'error');
    } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = '<i class="fas fa-play"></i> Start Analysis';
    }
});

function updateJobDisplay(jobData) {
    const jobId = jobData.job_id;
    activeJobs[jobId] = jobData;
    
    let jobElement = document.querySelector(`[data-job-id="${jobId}"]`);
    
    if (!jobElement) {
        const template = document.getElementById('jobTemplate');
        jobElement = template.content.cloneNode(true);
        jobElement.querySelector('.job-card').setAttribute('data-job-id', jobId);
        
        const container = document.getElementById('jobsContainer');
        if (container.children.length === 1 && container.querySelector('.text-center')) {
            container.innerHTML = '';
        }
        
        container.appendChild(jobElement);
        jobElement = document.querySelector(`[data-job-id="${jobId}"]`);
    }
    
    jobElement.querySelector('.job-title').textContent = `Analysis #${jobId.split('-')[0]}`;
    jobElement.querySelector('.university-name').textContent = jobData.university_name;
    jobElement.querySelector('.university-url').textContent = jobData.university_url || 'Auto-discovering...';

    const statusBadge = jobElement.querySelector('.status-badge');
    statusBadge.textContent = jobData.status.toUpperCase();
    statusBadge.className = 'badge status-badge ' + getStatusBadgeClass(jobData.status);

    const progressBar = jobElement.querySelector('.progress-bar');
    const progressPercent = jobElement.querySelector('.progress-percent');
    const currentTask = jobElement.querySelector('.current-task');
    
    progressBar.style.width = `${jobData.progress}%`;
    progressPercent.textContent = `${jobData.progress}%`;
    
    if (jobData.status === 'processing') {
        currentTask.innerHTML = `<i class="fas fa-spinner fa-spin loading-spinner"></i>${jobData.current_task}`;
    } else {
        currentTask.textContent = jobData.current_task || '';
    }

    const jobStats = jobElement.querySelector('.job-stats');
    if (jobData.total_urls_found !== undefined) {
        jobElement.querySelector('.total-urls').textContent = jobData.total_urls_found;
        jobElement.querySelector('.relevant-urls').textContent = jobData.relevant_urls_found || 0;
        jobStats.style.display = 'block';
    }
    
    const errorContainer = jobElement.querySelector('.error-message');
    if (jobData.error) {
        errorContainer.textContent = jobData.error;
        errorContainer.style.display = 'block';
    } else {
        errorContainer.style.display = 'none';
    }

    const resultsContainer = jobElement.querySelector('.results-container');
    const resultsDiv = jobElement.querySelector('.results');
    
    if (jobData.results && jobData.results.length > 0) {
        resultsDiv.innerHTML = '';
        
        jobData.results.forEach(result => {
            const resultElement = createResultElement(result);
            resultsDiv.appendChild(resultElement);
        });
        
        resultsContainer.style.display = 'block';
    } else if (jobData.status === 'completed') {
        resultsDiv.innerHTML = '<p class="text-muted">No donation recognition pages found.</p>';
        resultsContainer.style.display = 'block';
    }
}

function createResultElement(result) {
    const div = document.createElement('div');
    div.className = 'result-item ' + getConfidenceClass(result.confidence);
    
    const confidencePercent = Math.round(result.confidence * 100);
    
    div.innerHTML = `
        <div class="d-flex justify-content-between align-items-start mb-2">
            <h6 class="mb-1">
                <a href="${result.url}" target="_blank" class="text-decoration-none">
                    ${result.url}
                    <i class="fas fa-external-link-alt fa-xs"></i>
                </a>
            </h6>
            <span class="badge bg-primary">${confidencePercent}% confidence</span>
        </div>
        <div class="keywords">
            <strong>Matched keywords:</strong><br>
            ${result.matched_keywords.map(keyword => 
                `<span class="keyword-tag">${keyword}</span>`
            ).join('')}
        </div>
    `;
    
    return div;
}

function getStatusBadgeClass(status) {
    switch (status) {
        case 'processing': return 'bg-warning';
        case 'completed': return 'bg-success';
        case 'error': return 'bg-danger';
        default: return 'bg-secondary';
    }
}

function getConfidenceClass(confidence) {
    if (confidence >= 0.7) return 'confidence-high';
    if (confidence >= 0.4) return 'confidence-medium';
    return 'confidence-low';
}

function showToast(message, type) {
    const toast = document.createElement('div');
    toast.className = `alert alert-${type === 'error' ? 'danger' : 'success'} position-fixed top-0 end-0 m-3`;
    toast.style.zIndex = '9999';
    toast.textContent = message;
    
    document.body.appendChild(toast);
    
    setTimeout(() => {
        toast.remove();
    }, 5000);
}

async function refreshJobs() {
    try {
        const response = await fetch('/active_jobs');
        const jobs = await response.json();
        
        jobs.forEach(job => {
            updateJobDisplay(job);
        });
    } catch (error) {
        console.error('Error refreshing jobs:', error);
    }
}

document.addEventListener('DOMContentLoaded', function() {
    refreshJobs();
});
