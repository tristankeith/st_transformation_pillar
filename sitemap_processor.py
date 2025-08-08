import asyncio
import aiohttp
import json
import re
import urllib.parse
from typing import List, Dict, Optional, Set
from urllib.robotparser import RobotFileParser
import xml.etree.ElementTree as ET
from dataclasses import dataclass
import time
from ddgs import DDGS

@dataclass
class SitemapResult:
    url: str
    confidence: float
    matched_keywords: List[str]


class SitemapProcessor:
    def __init__(self, config_path: str = "config.json"):
        # load config
        with open(config_path, 'r') as f:
            self.config = json.load(f)
        
        self.donation_keywords = self.config['donation_keywords']
        self.high_value_keywords = self.config['high_value_keywords']
        self.confidence_weights = self.config['confidence_weights']
        self.sitemap_paths = self.config['sitemap_paths']
        self.processed_sitemaps: Set[str] = set()

    async def find_university_url(self, university_name: str) -> Optional[str]:
        try:
            search_query = f"{university_name.upper()} OFFICIAL WEBSITE"
            print(f"Searching DuckDuckGo for: {search_query}")
            
            # Use DDGS
            try:
                results = DDGS().text(search_query, max_results=1)
                
                if results and len(results) > 0:
                    first_result = results[0]
                    full_url = first_result['href']
                    print(f"Found search result: {full_url}")
                    
                    root_url = self._extract_root_url(full_url)
                    print(f"Extracted root URL: {root_url}")
                    
                    if await self._verify_url_accessible(root_url):
                        print(f"Found accessible URL: {root_url}")
                        return root_url
                    else:
                        print(f"URL Not Found: {root_url}")
                        return f"Cannot find URL. Error: URL_NOT_ACCESSIBLE. Reason: Found search result but URL {root_url} is not accessible"
                else:
                    return "Cannot find URL. Error: NO_SEARCH_RESULTS. Reason: DuckDuckGo returned no search results"
                    
            except Exception as search_error:
                error_msg = str(search_error)
                print(f"Search failed: {error_msg}")
                return f"Cannot find URL. Error: SEARCH_FAILED. Reason: {error_msg}"
            
        except Exception as e:
            error_msg = str(e)
            print(f"Error finding university URL: {error_msg}")
            return f"Cannot find URL. Error: GENERAL_ERROR. Reason: {error_msg}"

    def _extract_root_url(self, url: str) -> str:
        if not url:
            return url
        
        parsed = urllib.parse.urlparse(url)
        root_url = f"{parsed.scheme}://{parsed.netloc}"
        return root_url

    async def _verify_url_accessible(self, url: str) -> bool:
        try:
            headers = {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
            }
            
            async with aiohttp.ClientSession() as session:
                async with session.head(url, timeout=15, allow_redirects=True, headers=headers) as response:
                    # 200-299 status codes as accessible
                    is_accessible = 200 <= response.status < 300 #200 - accepted 
                    if is_accessible:
                        print(f"URL accessible: {url} (status: {response.status})")
                    else:
                        print(f"URL not accessible: {url} (status: {response.status})")
                    return is_accessible
        except asyncio.TimeoutError:
            print(f"URL timeout: {url}")
            return False
        except Exception as e:
            print(f"URL error: {url} - {e}")
            return False

    async def get_sitemaps(self, base_url: str) -> List[str]:
        discovered_sitemaps = set()  # handle dups
        
        if not base_url.startswith(('http://', 'https://')):
            base_url = 'https://' + base_url
        
        print(f"Discovering sitemaps for: {base_url}")
        
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=30)) as session:
            for path in self.sitemap_paths:
                sitemap_url = urllib.parse.urljoin(base_url, path)
            
                if sitemap_url in self.processed_sitemaps: # skip all already processed
                    print(f"Already processed: {sitemap_url}")
                    continue
                
                print(f"Checking sitemap: {sitemap_url}")
                
                try:
                    headers = {
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
                        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                        'Accept-Language': 'en-US,en;q=0.5',
                        'Accept-Encoding': 'gzip, deflate',
                        'DNT': '1',
                        'Connection': 'keep-alive',
                        'Upgrade-Insecure-Requests': '1'
                    }
                    
                    async with session.get(sitemap_url, allow_redirects=True, headers=headers) as response:
                        print(f"Response status for {sitemap_url}: {response.status}")
                        
                        if response.status == 200:
                            content = await response.text()
                            final_url = str(response.url)
                            
                            print(f"Found content at {final_url} (redirected from {sitemap_url})")
                            
                            self.processed_sitemaps.add(sitemap_url)
                            self.processed_sitemaps.add(final_url)
                            
                            if path == '/robots.txt':
                                sitemap_urls = self._parse_robots_txt(content)
                                print(f"Found {len(sitemap_urls)} sitemaps in robots.txt")
                                for url in sitemap_urls:
                                    if url not in self.processed_sitemaps:
                                        discovered_sitemaps.add(url)
                            else:
                                if self._is_sitemap_index(content):
                                    child_sitemaps = self._parse_sitemap_index(content)
                                    print(f"Found {len(child_sitemaps)} child sitemaps in sitemap index")
                                    for url in child_sitemaps:
                                        if url not in self.processed_sitemaps:
                                            discovered_sitemaps.add(url)
                                elif self._is_sitemap(content):
                                    discovered_sitemaps.add(final_url)
                                    print(f"Added regular sitemap: {final_url}")
                                else:
                                    print(f"Not a recognized sitemap format: {final_url}")
                        else:
                            print(f"HTTP {response.status} for {sitemap_url}")
                
                except asyncio.TimeoutError:
                    print(f"Timeout accessing {sitemap_url}")
                    continue
                except Exception as e:
                    print(f"Error accessing {sitemap_url}: {e}")
                    continue
            
            await self._process_discovered_sitemaps(session, discovered_sitemaps)
        
        final_sitemaps = list(discovered_sitemaps)
        
        print(f"Final discovered sitemaps: {len(final_sitemaps)}")
        for sitemap in final_sitemaps:
            print(f"\t- {sitemap}")
        
        return final_sitemaps

    async def _process_discovered_sitemaps(self, session: aiohttp.ClientSession, discovered_sitemaps: set):
        additional_sitemaps = list(discovered_sitemaps - self.processed_sitemaps)
        print(f"Processing {len(additional_sitemaps)} additional discovered sitemaps")
        
        for sitemap_url in additional_sitemaps:
            if sitemap_url in self.processed_sitemaps:
                continue
                
            print(f"Processing additional sitemap: {sitemap_url}")
            
            try:
                headers = {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
                }
                
                async with session.get(sitemap_url, allow_redirects=True, headers=headers) as response:
                    if response.status == 200:
                        content = await response.text()
                        final_url = str(response.url)
                        
                        self.processed_sitemaps.add(sitemap_url)
                        self.processed_sitemaps.add(final_url)
                        
                        if self._is_sitemap_index(content):
                            child_sitemaps = self._parse_sitemap_index(content)
                            print(f"Found {len(child_sitemaps)} child sitemaps in {sitemap_url}") # for childrens. sitemap in sitemap.
                            
                            new_sitemaps = set()
                            for url in child_sitemaps:
                                if url not in self.processed_sitemaps:
                                    discovered_sitemaps.add(url)
                                    new_sitemaps.add(url)
                            
                            if new_sitemaps:
                                await self._process_discovered_sitemaps(session, new_sitemaps)
                        
                        elif self._is_sitemap(content):
                            discovered_sitemaps.add(final_url)
                            print(f"Confirmed regular sitemap: {final_url}")
                        else:
                            print(f"Not a recognized sitemap format: {final_url}")
            
            except asyncio.TimeoutError:
                print(f"Timeout accessing additional sitemap {sitemap_url}")
                continue
            except Exception as e:
                print(f"Error accessing additional sitemap {sitemap_url}: {e}")
                continue

    def _is_sitemap(self, content: str) -> bool:
        content_lower = content.lower()
        return ('<urlset' in content_lower and 'xmlns' in content_lower) or \
               ('<url>' in content_lower and '<loc>' in content_lower)

    def _parse_robots_txt(self, content: str) -> List[str]:
        sitemaps = []
        for line in content.split('\n'):
            line = line.strip()
            if line.lower().startswith('sitemap:'):
                sitemap_url = line.split(':', 1)[1].strip()
                sitemaps.append(sitemap_url)
        return sitemaps

    def _is_sitemap_index(self, content: str) -> bool:
        return '<sitemapindex' in content.lower()

    def _parse_sitemap_index(self, content: str) -> List[str]:
        sitemaps = []
        try:
            root = ET.fromstring(content)
            namespace = {'ns': 'http://www.sitemaps.org/schemas/sitemap/0.9'}
            
            for sitemap in root.findall('.//ns:sitemap', namespace):
                loc = sitemap.find('ns:loc', namespace)
                if loc is not None:
                    sitemaps.append(loc.text)
        except ET.ParseError:
            sitemap_pattern = r'<loc>(.*?)</loc>'
            matches = re.findall(sitemap_pattern, content, re.IGNORECASE)
            sitemaps.extend(matches)
        
        return sitemaps

    async def parse_sitemap_urls(self, sitemap_url: str) -> List[str]:
        urls = []
        
        print(f"Parsing sitemap for individual URLs: {sitemap_url}")
        
        try:
            headers = {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
            }
            
            async with aiohttp.ClientSession() as session:
                async with session.get(sitemap_url, timeout=30, headers=headers) as response:
                    if response.status == 200:
                        content = await response.text()
                        print(f"Retrieved content from {sitemap_url} ({len(content)} characters)")
                        
                        if self._is_sitemap_index(content):
                            print(f"WARNING: {sitemap_url} is a sitemap index, not a regular sitemap")
                            print("This should have been processed in the discovery phase")
                            child_sitemaps = self._parse_sitemap_index(content)
                            print(f"Found {len(child_sitemaps)} child sitemaps that should be processed separately")
                            return []
                        
                        try:
                            cleaned_content = content
                            
                            cleaned_content = re.sub(r'<lastmod>([^<]*)\n</lastmod>', r'<lastmod>\1</lastmod>', cleaned_content)
                            cleaned_content = re.sub(r'<lastmod>([^<]*)\s*$', r'<lastmod>\1</lastmod>', cleaned_content, flags=re.MULTILINE)
                            
                            root = ET.fromstring(cleaned_content)
                            
                            # for ns
                            namespaces = {
                                'ns': 'http://www.sitemaps.org/schemas/sitemap/0.9',
                                'ns2': 'http://www.google.com/schemas/sitemap/0.84'
                            }
                            
                            url_elements = root.findall('.//ns:url', namespaces) or root.findall('.//ns2:url', namespaces)
                            
                            if not url_elements:
                                url_elements = root.findall('.//url')
                            
                            print(f"Found {len(url_elements)} <url> elements using XML parsing")
                            
                            for url_element in url_elements:
                                # Try with namespace first - don't use 'or' because empty elements are falsy
                                loc = None
                                loc_ns = url_element.find('ns:loc', namespaces)
                                loc_ns2 = url_element.find('ns2:loc', namespaces)
                                loc_no_ns = url_element.find('loc')
                                
                                if loc_ns is not None:
                                    loc = loc_ns
                                elif loc_ns2 is not None:
                                    loc = loc_ns2
                                elif loc_no_ns is not None:
                                    loc = loc_no_ns
                                
                                if loc is not None and loc.text and loc.text.strip():
                                    clean_url = loc.text.strip()
                                    urls.append(clean_url)
                                    print(f"\tFound URL: {clean_url}")
                            
                            print(f"Extracted {len(urls)} individual URLs using XML parsing")
                            
                        except ET.ParseError as e:
                            print(f"XML parsing failed: {e}, trying regex fallback")

                            url_pattern = r'<url[^>]*>.*?<loc>\s*(https?://[^\s<]+)\s*</loc>.*?</url>'
                            matches = re.findall(url_pattern, content, re.IGNORECASE | re.DOTALL)
                            urls.extend([match.strip() for match in matches if match.strip()])
                            print(f"Extracted {len(matches)} URLs using complete URL block regex")
                            
                            # 2nd
                            if not urls:
                                simple_pattern = r'<loc>\s*(https?://[^\s<]+)\s*</loc>'
                                simple_matches = re.findall(simple_pattern, content, re.IGNORECASE)
                                for match in simple_matches:
                                    match = match.strip()
                                    if match and not self._looks_like_sitemap_url(match):
                                        urls.append(match)
                                print(f"Extracted {len(urls)} URLs using simple loc regex")
                            
                            if not urls:
                                simple_pattern = r'<loc>(.*?)</loc>'
                                simple_matches = re.findall(simple_pattern, content, re.IGNORECASE)
                                for match in simple_matches:
                                    match = match.strip()
                                    if match and not self._looks_like_sitemap_url(match):
                                        urls.append(match)
                                print(f"Extracted {len(urls)} URLs using simple regex pattern")
                        
                        seen = set() # remove dups
                        unique_urls = []
                        for url in urls:
                            if url not in seen:
                                seen.add(url)
                                unique_urls.append(url)
                        
                        urls = unique_urls
                        print(f"Final unique URLs: {len(urls)}")
                        
                        if urls:
                            print("Sample URLs found:")
                            for i, url in enumerate(urls[:5]):
                                print(f"  {i+1}. {url}")
                            if len(urls) > 5:
                                print(f"  ... and {len(urls) - 5} more")
                        
                    else:
                        print(f"HTTP {response.status} when parsing sitemap {sitemap_url}")
        
        except asyncio.TimeoutError:
            print(f"Timeout parsing sitemap {sitemap_url}")
        except Exception as e:
            print(f"Error parsing sitemap {sitemap_url}: {e}")
        
        return urls

    def _looks_like_sitemap_url(self, url: str) -> bool:
        url_lower = url.lower()
        sitemap_indicators = [
            'sitemap',
            '.xml',
            'robots.txt'
        ]
        return any(indicator in url_lower for indicator in sitemap_indicators)
 
    def calculate_confidence(self, url: str, matched_keywords: List[str]) -> float:
        if not matched_keywords:
            return 0.0
        
        url_lower = url.lower()
        confidence = 0.0
        
        # Base score from number of keywords matched
        base_score = min(len(matched_keywords) / 3.0, 0.5)  # Max 0.5 for keyword count
        confidence += base_score
        
        # Boost for high-value keywords
        high_value_matches = [kw for kw in matched_keywords if kw.lower() in [hvk.lower() for hvk in self.high_value_keywords]]
        if high_value_matches:
            confidence += len(high_value_matches) * 0.2
        
        # Boost for keywords in URL path (not just query parameters)
        path_part = url_lower.split('?')[0]  # Remove query parameters
        path_matches = sum(1 for kw in matched_keywords if kw.lower() in path_part)
        if path_matches > 0:
            confidence += path_matches * 0.15
        
        # Boost for keywords in directory structure
        path_segments = path_part.split('/')
        for segment in path_segments:
            for keyword in matched_keywords:
                if keyword.lower() == segment or keyword.lower() in segment:
                    confidence += 0.1
        
        # Boost for specific URL patterns that indicate donation pages
        donation_patterns = [
            'giving', 'donate', 'support', 'contribute', 'fund',
            'scholarship', 'endowment', 'philanthropy', 'recognition'
        ]
        
        for pattern in donation_patterns:
            if pattern in url_lower:
                confidence += 0.15
        
        # Penalty for very generic or deep URLs
        path_depth = url_lower.count('/') - 2  # Subtract protocol and domain
        if path_depth > 5:
            confidence -= 0.1  # Penalty for very deep URLs
        
        # Boost for URLs that look like dedicated donation/giving sections
        if any(term in url_lower for term in ['/giving/', '/donation/', '/donate/', '/support/', '/philanthropy/']):
            confidence += 0.3
        
        # Ensure confidence is between 0 and 1
        confidence = max(0.0, min(confidence, 1.0))
        
        return round(confidence, 3)

    async def analyze_urls(self, urls: List[str]) -> List[SitemapResult]:
        results = []
        
        print(f"Analyzing {len(urls)} URLs for donation keywords...")
        
        filtered_urls = self._filter_valid_urls(urls)
        print(f"Filtered to {len(filtered_urls)} valid page URLs")
        
        for i, url in enumerate(filtered_urls):
            if i % 100 == 0:  # Progress indicator
                print(f"Analyzed {i}/{len(filtered_urls)} URLs...")
            
            matched_keywords = []
            url_lower = url.lower()
            
            for keyword in self.donation_keywords:
                keyword_lower = keyword.lower()
                
                if self._keyword_matches_url(keyword_lower, url_lower):
                    matched_keywords.append(keyword)
            
            if matched_keywords:
                confidence = self.calculate_confidence(url, matched_keywords)
                if confidence > 0.1:  # Minimum confidence threshold
                    result = SitemapResult(
                        url=url,
                        confidence=confidence,
                        matched_keywords=matched_keywords
                    )
                    results.append(result)
                    
                    if confidence > 0.7:
                        print(f"\tHigh confidence match: {url} ({confidence:.2f}) - {matched_keywords}")
        
        # Sort by confidence (highest first)
        results.sort(key=lambda x: x.confidence, reverse=True)
        
        print(f"Found {len(results)} URLs with donation-related keywords")
        print(f"Top confidence scores: {[r.confidence for r in results[:5]]}")
        
        return results

    def _filter_valid_urls(self, urls: List[str]) -> List[str]:
        filtered = []
        
        excluded_extensions = {
            '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
            '.jpg', '.jpeg', '.png', '.gif', '.svg', '.ico',
            '.js', '.css', '.xml', '.txt', '.zip', '.exe'
        }
        
        excluded_patterns = [
            '/api/', '/admin/', '/wp-admin/', '/wp-content/',
            '/assets/', '/static/', '/media/', '/images/',
            'login', 'logout', 'signin', 'signup',
            'search?', 'filter?', 'sort?'
        ]
        
        for url in urls:
            url_lower = url.lower()
            # skip if:
            # excluded extension
            if any(url_lower.endswith(ext) for ext in excluded_extensions):
                continue
            
            # matches excluded patterns
            if any(pattern in url_lower for pattern in excluded_patterns):
                continue
            
            # looks like a sitemap or feed
            if any(term in url_lower for term in ['sitemap', 'feed', 'rss', 'atom']):
                continue
            
            # it's too generic (homepage, contact, about without specific paths)
            path_part = url_lower.split('/')[-1] if '/' in url_lower else url_lower
            if path_part in ['', 'index.html', 'index.php', 'home']:
                continue
            
            filtered.append(url)
        
        return filtered

    def _keyword_matches_url(self, keyword: str, url: str) -> bool:
        if keyword in url:
            return True
        
        # Check for word boundary matches
        word_pattern = r'\b' + re.escape(keyword) + r'\b'
        if re.search(word_pattern, url, re.IGNORECASE):
            return True
        
        # Check for related forms (plural/singular)
        if keyword.endswith('s') and keyword[:-1] in url:
            return True
        elif keyword + 's' in url:
            return True
        
        # Check for URL-encoded spaces (donation -> donation%20, donor -> donor-)
        if keyword.replace(' ', '%20') in url or keyword.replace(' ', '-') in url:
            return True
        
        return False

    async def process_university(self, university_name: str, university_url: Optional[str] = None) -> Dict:
        result = {
            'university_name': university_name,
            'university_url': university_url,
            'status': 'processing',
            'progress': 0,
            'current_task': 'Starting analysis...',
            'results': [],
            'error': None
        }
        
        try:
            result['current_task'] = 'Finding university URL...'
            result['progress'] = 10
            
            if not university_url:
                university_url = await self.find_university_url(university_name)
                if not university_url:
                    result['error'] = 'Could not find university URL'
                    result['status'] = 'error'
                    return result
            
            result['university_url'] = university_url
            result['progress'] = 20
            
            result['current_task'] = 'Discovering sitemaps...'
            result['progress'] = 30
            
            self.processed_sitemaps.clear()  # Reset for each university
            sitemaps = await self.get_sitemaps(university_url)
            
            if not sitemaps:
                result['error'] = 'No sitemaps found'
                result['status'] = 'error'
                return result
            
            result['progress'] = 50
            
            result['current_task'] = 'Parsing sitemaps...'
            all_urls = []
            
            for i, sitemap in enumerate(sitemaps):
                urls = await self.parse_sitemap_urls(sitemap)
                all_urls.extend(urls)
                
                # Update progress
                progress = 50 + (i + 1) / len(sitemaps) * 30
                result['progress'] = int(progress)
            
            result['progress'] = 80
            
            result['current_task'] = 'Analyzing URLs for donation content...'
            donation_results = await self.analyze_urls(all_urls)
            
            result['results'] = [
                {
                    'url': r.url,
                    'confidence': r.confidence,
                    'matched_keywords': r.matched_keywords
                }
                for r in donation_results
            ]
            
            result['progress'] = 100
            result['current_task'] = 'Analysis complete!'
            result['status'] = 'completed'
            
        except Exception as e:
            result['error'] = str(e)
            result['status'] = 'error'
        
        return result
