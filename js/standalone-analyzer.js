/**
 * Standalone University Donation Recognition Analyzer
 * Client-side implementation of sitemap processing and donation page detection
 * Independent of Flask backend - all processing happens in the browser
 */

class StandaloneDonationAnalyzer {
    constructor() {
        this.analysisResults = new Map();
        this.currentAnalysisId = null;
        this.donationKeywords = [
            'donation', 'donate', 'giving', 'gift', 'gifts', 'contribute', 'contribution',
            'support', 'fund', 'funding', 'endowment', 'scholarship', 'fellowship',
            'philanthropy', 'philanthropic', 'charitable', 'charity', 'foundation',
            'tribute', 'memorial', 'honor', 'recognition', 'patron', 'benefactor',
            'alumni giving', 'annual fund', 'capital campaign', 'major gifts',
            'planned giving', 'legacy', 'bequest', 'donor', 'sponsors', 'sponsorship',
            'supporter', 'contributor', 'president', 'report', 'impact', 'newsletter',
            'funder', 'partner', 'sustainer', 'circle', 'year', 'review', 'leadership'
        ];
        
        this.highValueKeywords = [
            'major gifts', 'planned giving', 'capital campaign', 'endowment',
            'philanthropy', 'foundation', 'donor recognition', 'giving societies'
        ];
        
        this.sitemapPaths = [
            '/sitemap.xml',
            '/sitemap_index.xml',
            '/sitemaps.xml',
            '/sitemap/sitemap.xml',
            '/sitemap/index.xml',
            '/robots.txt'
        ];
        
        this.init();
    }

    init() {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => this.setupEventListeners());
        } else {
            this.setupEventListeners();
        }
    }

    setupEventListeners() {
        // Cache DOM elements
        this.form = document.getElementById('analysisForm');
        this.resultsContainer = document.getElementById('resultsContainer');
        this.resultTemplate = document.getElementById('resultTemplate');
        this.confidenceSlider = document.getElementById('confidenceThreshold');
        this.confidenceValue = document.getElementById('confidenceValue');
        this.donationKeywordsTextarea = document.getElementById('donationKeywords');

        // Setup form submission
        this.form.addEventListener('submit', (e) => this.handleFormSubmit(e));

        // Setup confidence slider
        this.confidenceSlider.addEventListener('input', (e) => {
            this.confidenceValue.textContent = e.target.value + '%';
        });

        // Setup donation keywords textarea
        this.initializeDonationKeywords();
        this.donationKeywordsTextarea.addEventListener('input', () => this.updateDonationKeywords());

        // Setup global functions
        window.clearResults = () => this.clearResults();
        window.resetKeywords = () => this.resetDonationKeywords();

        // Setup event delegation for dynamically created buttons
        document.addEventListener('click', (e) => {
            // Check for show-all-links button clicks
            if (e.target.matches('.show-all-links') || e.target.closest('.show-all-links')) {
                console.log('Show All Links button clicked!');
                const button = e.target.matches('.show-all-links') ? e.target : e.target.closest('.show-all-links');
                const analysisCard = button.closest('.analysis-result');
                
                if (analysisCard) {
                    const analysisId = analysisCard.getAttribute('data-analysis-id');
                    console.log('Opening links for analysis:', analysisId);
                    this.showAllLinksInNewTab(analysisId);
                } else {
                    console.error('Could not find analysis card');
                }
            }
        });

        // Focus on university name input
        document.getElementById('universityName')?.focus();

        console.log('Standalone Donation Analyzer initialized');
    }

    async handleFormSubmit(event) {
        event.preventDefault();

        console.log('Form submitted - starting analysis...');
        
        // Disable submit button immediately
        const submitBtn = document.getElementById('submitBtn');
        this.setSubmitButtonState(submitBtn, true);

        try {
            const universityName = document.getElementById('universityName').value.trim();
            let universityUrl = document.getElementById('universityUrl').value.trim();
            const customSitemaps = document.getElementById('customSitemaps').value.trim();
            const maxUrls = parseInt(document.getElementById('maxUrls').value) || 1000;
            const confidenceThreshold = parseInt(document.getElementById('confidenceThreshold').value) / 100;

            console.log('Form data:', { universityName, universityUrl, maxUrls, confidenceThreshold });

            // Validate inputs
            if (!universityName || !universityUrl) {
                this.showToast('University name and URL are required', 'error');
                return;
            }

            // Normalize URL (add https:// if missing) before validation
            universityUrl = this.normalizeUrl(universityUrl);

            if (!this.isValidUrl(universityUrl)) {
                this.showToast('Please enter a valid URL (e.g., example.edu or https://example.edu)', 'error');
                return;
            }

            // Generate unique analysis ID
            const analysisId = this.generateId();
            this.currentAnalysisId = analysisId;

            console.log('Generated analysis ID:', analysisId);

            // Prepare analysis configuration
            const config = {
                analysisId,
                universityName,
                universityUrl: universityUrl, // Already normalized
                customSitemaps: customSitemaps ? customSitemaps.split('\n').map(s => s.trim()).filter(s => s) : [],
                maxUrls,
                confidenceThreshold
            };

            console.log('Analysis config:', config);

            // Show immediate feedback
            this.showToast('Analysis started! Check progress below.', 'success');

            // Start analysis
            await this.startAnalysis(config);

        } catch (error) {
            console.error('Error in form submission:', error);
            this.showToast('Failed to start analysis: ' + error.message, 'error');
        } finally {
            // Re-enable submit button
            const submitBtn = document.getElementById('submitBtn');
            this.setSubmitButtonState(submitBtn, false);
        }
    }

    async startAnalysis(config) {
        console.log('Starting analysis with config:', config);
        
        const analysisData = {
            analysisId: config.analysisId,
            universityName: config.universityName,
            universityUrl: config.universityUrl,
            status: 'processing',
            progress: 0,
            currentTask: 'Initializing analysis...',
            sitemapCount: 0,
            totalUrls: 0,
            relevantUrls: 0,
            results: [],
            error: null,
            startTime: Date.now()
        };

        // Store and display initial state
        this.analysisResults.set(config.analysisId, analysisData);
        this.createAnalysisCard(analysisData);
        console.log('Created analysis card');

        try {
            // Add small delay to ensure UI updates
            await new Promise(resolve => setTimeout(resolve, 100));
            
            // Step 1: Discover sitemaps
            console.log('Step 1: Discovering sitemaps...');
            this.updateProgress(config.analysisId, 'Discovering sitemaps...', 10);
            await new Promise(resolve => setTimeout(resolve, 200)); // Visual delay
            
            const sitemaps = await this.discoverSitemaps(config.universityUrl, config.customSitemaps);
            console.log('Discovered sitemaps:', sitemaps);
            
            if (sitemaps.length === 0) {
                throw new Error('No accessible sitemaps found. This might be due to CORS restrictions. Try adding custom sitemap URLs.');
            }

            this.updateProgress(config.analysisId, `Found ${sitemaps.length} sitemap(s) - proceeding to parse...`, 20);
            this.updateStats(config.analysisId, { sitemapCount: sitemaps.length });
            await new Promise(resolve => setTimeout(resolve, 500)); // Visual delay

            // Step 2: Parse sitemaps for URLs
            console.log('Step 2: Parsing sitemaps...');
            this.updateProgress(config.analysisId, 'Parsing sitemaps for URLs...', 30);
            await new Promise(resolve => setTimeout(resolve, 200));
            
            const allUrls = await this.parseAllSitemaps(config.analysisId, sitemaps, config.maxUrls);
            console.log('Parsed URLs count:', allUrls.length);

            if (allUrls.length === 0) {
                throw new Error('No URLs found in sitemaps. The sitemaps might be empty or inaccessible.');
            }

            this.updateProgress(config.analysisId, `Found ${allUrls.length} URLs - analyzing for donation content...`, 60);
            this.updateStats(config.analysisId, { totalUrls: allUrls.length });
            await new Promise(resolve => setTimeout(resolve, 500));

            // Step 3: Analyze URLs for donation content
            console.log('Step 3: Analyzing URLs...');
            this.updateProgress(config.analysisId, 'Analyzing URLs for donation content...', 70);
            await new Promise(resolve => setTimeout(resolve, 200));
            
            const donationResults = this.analyzeUrls(allUrls, config.confidenceThreshold);
            console.log('Donation results found:', donationResults.length);

            this.updateProgress(config.analysisId, `Analysis complete! Found ${donationResults.length} relevant URLs`, 100);
            this.updateStats(config.analysisId, { relevantUrls: donationResults.length });

            // Finalize results
            const finalData = {
                ...this.analysisResults.get(config.analysisId),
                status: 'completed',
                progress: 100,
                currentTask: `Analysis complete! Found ${donationResults.length} relevant URLs`,
                results: donationResults,
                endTime: Date.now()
            };

            this.analysisResults.set(config.analysisId, finalData);
            this.updateAnalysisDisplay(finalData);
            
            // Show completion toast
            this.showToast(`Analysis completed! Found ${donationResults.length} donation-related pages.`, 'success');
            console.log('Analysis completed successfully');

        } catch (error) {
            console.error('Analysis error:', error);
            const errorData = {
                ...this.analysisResults.get(config.analysisId),
                status: 'error',
                error: error.message,
                currentTask: 'Analysis failed',
                endTime: Date.now()
            };

            this.analysisResults.set(config.analysisId, errorData);
            this.updateAnalysisDisplay(errorData);
            this.showToast('Analysis failed: ' + error.message, 'error');
        }
    }

    async discoverSitemaps(baseUrl, customSitemaps = []) {
        console.log('Discovering sitemaps for:', baseUrl);
        console.log('Custom sitemaps provided:', customSitemaps);
        
        const discoveredSitemaps = new Set();
        
        // Ensure customSitemaps is an array
        if (!Array.isArray(customSitemaps)) {
            console.warn('customSitemaps is not an array, converting:', customSitemaps);
            customSitemaps = [];
        }
        
        // Add custom sitemaps first
        try {
            customSitemaps.forEach(sitemap => {
                if (sitemap && this.isValidUrl(sitemap)) {
                    discoveredSitemaps.add(sitemap);
                    console.log('Added custom sitemap:', sitemap);
                }
            });
        } catch (error) {
            console.error('Error processing custom sitemaps:', error);
        }

        // Try standard sitemap paths
        console.log('Checking standard sitemap paths...');
        try {
            for (const path of this.sitemapPaths) {
                try {
                    const sitemapUrl = new URL(path, baseUrl).href;
                    console.log('Checking sitemap URL:', sitemapUrl);
                    
                    const isAccessible = await this.checkUrlAccessibility(sitemapUrl);
                    console.log(`Sitemap ${sitemapUrl} accessible:`, isAccessible);
                    
                    if (isAccessible) {
                        discoveredSitemaps.add(sitemapUrl);
                        console.log('Added discovered sitemap:', sitemapUrl);
                        
                        // If it's robots.txt, try to extract additional sitemaps
                        if (path === '/robots.txt') {
                            console.log('Extracting sitemaps from robots.txt...');
                            try {
                                const robotsSitemaps = await this.extractSitemapsFromRobots(sitemapUrl);
                                console.log('Found sitemaps in robots.txt:', robotsSitemaps);
                                if (Array.isArray(robotsSitemaps)) {
                                    robotsSitemaps.forEach(url => {
                                        if (url && this.isValidUrl(url)) {
                                            discoveredSitemaps.add(url);
                                            console.log('Added robots.txt sitemap:', url);
                                        }
                                    });
                                }
                            } catch (robotsError) {
                                console.warn('Error extracting from robots.txt:', robotsError);
                            }
                        }
                    }
                } catch (pathError) {
                    console.warn(`Failed to check sitemap path ${path}:`, pathError);
                }
            }
        } catch (error) {
            console.error('Error checking standard sitemap paths:', error);
        }

        const result = Array.from(discoveredSitemaps);
        console.log('Final discovered sitemaps:', result);
        return result;
    }

    async checkUrlAccessibility(url) {
        console.log('Checking accessibility for:', url);
        
        try {
            // First try direct access
            console.log('Trying direct access...');
            const response = await fetch(url, { 
                method: 'HEAD', 
                mode: 'no-cors',
                cache: 'no-cache',
                signal: AbortSignal.timeout(10000) // 10 second timeout
            });
            console.log('Direct access successful for:', url);
            return true;
        } catch (error) {
            console.log('Direct access failed, trying CORS proxy...', error.message);
            
            // Try with a CORS proxy as fallback
            try {
                const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`;
                console.log('Trying proxy URL:', proxyUrl);
                
                const response = await fetch(proxyUrl, {
                    signal: AbortSignal.timeout(15000) // 15 second timeout
                });
                const accessible = response.ok;
                console.log(`Proxy access ${accessible ? 'successful' : 'failed'} for:`, url);
                return accessible;
            } catch (proxyError) {
                console.log('Proxy access also failed:', proxyError.message);
                return false;
            }
        }
    }

    async extractSitemapsFromRobots(robotsUrl) {
        const sitemaps = [];
        try {
            console.log('Extracting sitemaps from robots.txt:', robotsUrl);
            const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(robotsUrl)}`;
            const response = await fetch(proxyUrl, {
                signal: AbortSignal.timeout(10000) // 10 second timeout
            });
            
            if (response.ok) {
                const text = await response.text();
                console.log('Robots.txt content length:', text.length);
                
                const lines = text.split('\n');
                
                for (const line of lines) {
                    const trimmedLine = line.trim();
                    if (trimmedLine.toLowerCase().startsWith('sitemap:')) {
                        const parts = trimmedLine.split(':');
                        if (parts.length >= 2) {
                            // Rejoin everything after the first colon (in case URL contains colons)
                            const sitemapUrl = parts.slice(1).join(':').trim();
                            if (sitemapUrl && this.isValidUrl(sitemapUrl)) {
                                sitemaps.push(sitemapUrl);
                                console.log('Found sitemap in robots.txt:', sitemapUrl);
                            }
                        }
                    }
                }
                
                console.log(`Extracted ${sitemaps.length} sitemaps from robots.txt`);
            } else {
                console.warn('Failed to fetch robots.txt:', response.status, response.statusText);
            }
        } catch (error) {
            console.warn('Failed to extract sitemaps from robots.txt:', error);
        }
        
        return sitemaps; // Always return an array
    }

    async parseAllSitemaps(analysisId, sitemaps, maxUrls) {
        console.log('Parsing all sitemaps:', sitemaps);
        
        // Ensure sitemaps is an array
        if (!Array.isArray(sitemaps)) {
            console.error('Sitemaps is not an array:', sitemaps);
            return [];
        }
        
        const allUrls = new Set();
        let processedCount = 0;

        for (const sitemapUrl of sitemaps) {
            if (allUrls.size >= maxUrls) {
                console.log(`Reached max URLs limit (${maxUrls}), stopping sitemap parsing`);
                break;
            }

            try {
                const progressPercent = 30 + (processedCount * 25 / sitemaps.length);
                this.updateProgress(analysisId, `Parsing sitemap ${processedCount + 1}/${sitemaps.length}: ${this.truncateUrl(sitemapUrl, 50)}`, progressPercent);
                console.log(`Parsing sitemap ${processedCount + 1}/${sitemaps.length}: ${sitemapUrl}`);
                
                const urls = await this.parseSitemapUrls(sitemapUrl);
                console.log(`Found ${urls.length} URLs in sitemap: ${sitemapUrl}`);
                
                let addedCount = 0;
                if (Array.isArray(urls)) {
                    urls.forEach(url => {
                        if (url && typeof url === 'string' && allUrls.size < maxUrls) {
                            allUrls.add(url);
                            addedCount++;
                        }
                    });
                } else {
                    console.warn('URLs returned is not an array:', urls);
                }
                
                console.log(`Added ${addedCount} new URLs (total: ${allUrls.size})`);
                processedCount++;
                
                // Add small delay for visual feedback
                await new Promise(resolve => setTimeout(resolve, 300));
                
            } catch (error) {
                console.warn(`Failed to parse sitemap: ${sitemapUrl}`, error);
                // Continue with next sitemap instead of failing completely
                processedCount++;
            }
        }

        const result = Array.from(allUrls);
        console.log(`Total URLs collected from all sitemaps: ${result.length}`);
        return result;
    }

    async parseSitemapUrls(sitemapUrl) {
        const urls = [];
        
        try {
            console.log('Parsing sitemap URLs from:', sitemapUrl);
            
            // Use CORS proxy to access sitemap
            const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(sitemapUrl)}`;
            const response = await fetch(proxyUrl, {
                signal: AbortSignal.timeout(15000) // 15 second timeout
            });
            
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }
            
            const xmlText = await response.text();
            console.log('Retrieved XML content length:', xmlText.length);
            
            if (!xmlText || xmlText.trim().length === 0) {
                console.warn('Empty XML content received');
                return urls;
            }
            
            // Check if it's a sitemap index or regular sitemap
            if (this.isSitemapIndex(xmlText)) {
                console.log('Detected sitemap index, parsing child sitemaps...');
                // Parse sitemap index and recursively get child sitemaps
                const childSitemaps = this.parseSitemapIndex(xmlText);
                console.log('Found child sitemaps:', childSitemaps);
                
                for (const childSitemap of childSitemaps) {
                    try {
                        const childUrls = await this.parseSitemapUrls(childSitemap);
                        if (Array.isArray(childUrls)) {
                            urls.push(...childUrls);
                        }
                    } catch (childError) {
                        console.warn(`Failed to parse child sitemap ${childSitemap}:`, childError);
                    }
                }
            } else {
                console.log('Detected regular sitemap, extracting URLs...');
                // Parse regular sitemap for URLs
                const extractedUrls = this.extractUrlsFromSitemap(xmlText);
                if (Array.isArray(extractedUrls)) {
                    urls.push(...extractedUrls);
                }
            }
            
            console.log(`Extracted ${urls.length} URLs from sitemap: ${sitemapUrl}`);
            
        } catch (error) {
            console.warn(`Failed to parse sitemap ${sitemapUrl}:`, error);
        }
        
        return urls; // Always return an array
    }

    isSitemapIndex(xmlText) {
        return xmlText.toLowerCase().includes('<sitemapindex');
    }

    parseSitemapIndex(xmlText) {
        const sitemaps = [];
        const locPattern = /<loc>(.*?)<\/loc>/gi;
        let match;
        
        while ((match = locPattern.exec(xmlText)) !== null) {
            const url = match[1].trim();
            if (this.isValidUrl(url) && this.looksLikeSitemap(url)) {
                sitemaps.push(url);
            }
        }
        
        return sitemaps;
    }

    extractUrlsFromSitemap(xmlText) {
        const urls = [];
        const locPattern = /<loc>(.*?)<\/loc>/gi;
        let match;
        
        while ((match = locPattern.exec(xmlText)) !== null) {
            const url = match[1].trim();
            if (this.isValidUrl(url) && !this.looksLikeSitemap(url)) {
                urls.push(url);
            }
        }
        
        return this.filterValidPageUrls(urls);
    }

    filterValidPageUrls(urls) {
        const excludedExtensions = [
            '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
            '.jpg', '.jpeg', '.png', '.gif', '.svg', '.ico', '.webp',
            '.js', '.css', '.xml', '.txt', '.zip', '.exe', '.dmg'
        ];
        
        const excludedPatterns = [
            '/api/', '/admin/', '/wp-admin/', '/wp-content/',
            '/assets/', '/static/', '/media/', '/images/', '/img/',
            'login', 'logout', 'signin', 'signup', 'register',
            'search?', 'filter?', 'sort?', '?page=', '?p='
        ];
        
        return urls.filter(url => {
            const urlLower = url.toLowerCase();
            
            // Skip excluded extensions
            if (excludedExtensions.some(ext => urlLower.endsWith(ext))) {
                return false;
            }
            
            // Skip excluded patterns
            if (excludedPatterns.some(pattern => urlLower.includes(pattern))) {
                return false;
            }
            
            // Skip sitemap and feed URLs
            if (['sitemap', 'feed', 'rss', 'atom'].some(term => urlLower.includes(term))) {
                return false;
            }
            
            return true;
        });
    }

    analyzeUrls(urls, confidenceThreshold) {
        const results = [];
        
        for (const url of urls) {
            const matchedKeywords = this.findMatchingKeywords(url);
            
            if (matchedKeywords.length > 0) {
                const confidence = this.calculateConfidence(url, matchedKeywords);
                
                if (confidence >= confidenceThreshold) {
                    results.push({
                        url,
                        confidence: Math.round(confidence * 1000) / 1000, // Round to 3 decimal places
                        matchedKeywords
                    });
                }
            }
        }
        
        // Sort by confidence (highest first)
        return results.sort((a, b) => b.confidence - a.confidence);
    }

    findMatchingKeywords(url) {
        const urlLower = url.toLowerCase();
        const matched = [];
        
        for (const keyword of this.donationKeywords) {
            if (this.keywordMatchesUrl(keyword.toLowerCase(), urlLower)) {
                matched.push(keyword);
            }
        }
        
        return matched;
    }

    keywordMatchesUrl(keyword, url) {
        // Direct match
        if (url.includes(keyword)) {
            return true;
        }
        
        // Word boundary match
        const wordPattern = new RegExp(`\\b${keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
        if (wordPattern.test(url)) {
            return true;
        }
        
        // Plural/singular variations
        if (keyword.endsWith('s') && url.includes(keyword.slice(0, -1))) {
            return true;
        }
        if (!keyword.endsWith('s') && url.includes(keyword + 's')) {
            return true;
        }
        
        // URL-encoded variations
        if (url.includes(keyword.replace(' ', '%20')) || url.includes(keyword.replace(' ', '-'))) {
            return true;
        }
        
        return false;
    }

    calculateConfidence(url, matchedKeywords) {
        if (!matchedKeywords.length) return 0;
        
        const urlLower = url.toLowerCase();
        let confidence = 0;
        
        // Base score from keyword count
        confidence += Math.min(matchedKeywords.length / 3.0, 0.5);
        
        // Boost for high-value keywords
        const highValueMatches = matchedKeywords.filter(kw => 
            this.highValueKeywords.some(hvk => hvk.toLowerCase().includes(kw.toLowerCase()))
        );
        confidence += highValueMatches.length * 0.2;
        
        // Boost for keywords in URL path
        const pathPart = urlLower.split('?')[0];
        const pathMatches = matchedKeywords.filter(kw => pathPart.includes(kw.toLowerCase()));
        confidence += pathMatches.length * 0.15;
        
        // Boost for specific donation URL patterns
        const donationPatterns = ['giving', 'donate', 'support', 'contribute', 'fund', 'scholarship', 'endowment'];
        for (const pattern of donationPatterns) {
            if (urlLower.includes(pattern)) {
                confidence += 0.15;
            }
        }
        
        // Boost for dedicated donation sections
        if (['/giving/', '/donation/', '/donate/', '/support/', '/philanthropy/'].some(term => urlLower.includes(term))) {
            confidence += 0.3;
        }
        
        // Penalty for very deep URLs
        const pathDepth = urlLower.split('/').length - 3;
        if (pathDepth > 5) {
            confidence -= 0.1;
        }
        
        return Math.max(0, Math.min(1, confidence));
    }

    // UI Management Methods
    createAnalysisCard(analysisData) {
        console.log('Creating analysis card for:', analysisData.analysisId);
        this.ensureResultsContainerReady();
        
        const cardElement = this.resultTemplate.content.cloneNode(true);
        const card = cardElement.querySelector('.analysis-result');
        
        if (!card) {
            console.error('Failed to find analysis-result element in template');
            return;
        }
        
        // Set up collapsible functionality
        const collapseId = `collapse-${analysisData.analysisId}`;
        const cardHeader = cardElement.querySelector('.card-header');
        const collapseDiv = cardElement.querySelector('.analysis-collapse');
        const collapseIcon = cardElement.querySelector('.collapse-icon');
        
        if (cardHeader && collapseDiv) {
            cardHeader.setAttribute('data-bs-target', `#${collapseId}`);
            cardHeader.setAttribute('aria-controls', collapseId);
            collapseDiv.id = collapseId;
            
            // Add event listener for collapse icon rotation
            cardHeader.addEventListener('click', () => {
                setTimeout(() => {
                    const isCollapsed = collapseDiv.classList.contains('show');
                    if (collapseIcon) {
                        collapseIcon.classList.toggle('collapsed', !isCollapsed);
                    }
                }, 50);
            });
        }
        
        card.setAttribute('data-analysis-id', analysisData.analysisId);
        this.updateAnalysisCardContent(cardElement, analysisData);
        
        this.resultsContainer.appendChild(cardElement);
        console.log('Analysis card created and added to container');
        
        // Scroll to the new card
        setTimeout(() => {
            const addedCard = this.resultsContainer.querySelector(`[data-analysis-id="${analysisData.analysisId}"]`);
            if (addedCard) {
                addedCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        }, 100);
    }

    updateAnalysisDisplay(analysisData) {
        const card = this.resultsContainer.querySelector(`[data-analysis-id="${analysisData.analysisId}"]`);
        if (card) {
            // When updating an existing card, pass the card element directly
            this.updateAnalysisCardContent(card, analysisData);
        } else {
            console.warn('Could not find analysis card for ID:', analysisData.analysisId);
        }
    }

    updateAnalysisCardContent(cardElement, analysisData) {
        // Handle both document fragments and actual elements
        const isFragment = cardElement.nodeType === Node.DOCUMENT_FRAGMENT_NODE;
        const actualCardElement = isFragment ? cardElement : cardElement;
        
        console.log('Updating analysis card content for:', analysisData.analysisId, 'isFragment:', isFragment);
        
        // Update title and basic info
        const titleElement = actualCardElement.querySelector('.analysis-title');
        const nameElement = actualCardElement.querySelector('.university-name');
        const urlElement = actualCardElement.querySelector('.university-url');
        
        if (titleElement) titleElement.textContent = `Analysis: ${analysisData.universityName}`;
        if (nameElement) nameElement.textContent = analysisData.universityName;
        
        if (urlElement) {
            urlElement.innerHTML = `<a href="${analysisData.universityUrl}" target="_blank" class="text-decoration-none">${analysisData.universityUrl} <i class="fas fa-external-link-alt fa-xs"></i></a>`;
        }
        
        // Update status badge
        this.updateStatusBadge(actualCardElement, analysisData.status);
        
        // Update progress
        this.updateProgressBar(actualCardElement, analysisData);
        
        // Update statistics
        this.updateAnalysisStatistics(actualCardElement, analysisData);
        
        // Handle error display
        this.updateErrorDisplay(actualCardElement, analysisData);
        
        // Update results
        this.updateResultsDisplay(actualCardElement, analysisData);
    }

    updateStatusBadge(cardElement, status) {
        const badge = cardElement.querySelector('.status-badge');
        if (!badge) {
            console.error('Status badge element not found');
            return;
        }
        
        badge.className = 'badge status-badge';
        
        // Find the actual card element (not the document fragment)
        const actualCard = cardElement.querySelector ? cardElement.querySelector('.analysis-result') : cardElement;
        
        switch (status) {
            case 'processing':
                badge.classList.add('bg-primary');
                badge.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Processing';
                if (actualCard && actualCard.classList) {
                    actualCard.classList.add('processing');
                }
                break;
            case 'completed':
                badge.classList.add('bg-success');
                badge.innerHTML = '<i class="fas fa-check"></i> Completed';
                if (actualCard && actualCard.classList) {
                    actualCard.classList.remove('processing');
                }
                break;
            case 'error':
                badge.classList.add('bg-danger');
                badge.innerHTML = '<i class="fas fa-exclamation-triangle"></i> Error';
                if (actualCard && actualCard.classList) {
                    actualCard.classList.remove('processing');
                }
                break;
        }
    }

    updateProgressBar(cardElement, analysisData) {
        const progressBar = cardElement.querySelector('.progress-bar');
        const progressPercent = cardElement.querySelector('.progress-percent');
        const currentTask = cardElement.querySelector('.current-task');
        
        const progress = Math.max(0, Math.min(100, analysisData.progress || 0));
        
        if (progressBar) {
            progressBar.style.width = `${progress}%`;
            // Add smooth transition
            progressBar.style.transition = 'width 0.3s ease-in-out';
            
            // Update progress bar color based on status
            progressBar.className = 'progress-bar';
            if (analysisData.status === 'error') {
                progressBar.classList.add('bg-danger');
            } else if (analysisData.status === 'completed') {
                progressBar.classList.add('bg-success');
            } else {
                progressBar.classList.add('bg-primary');
            }
        }
        
        if (progressPercent) {
            progressPercent.textContent = `${progress}%`;
        }
        
        if (currentTask) {
            if (analysisData.status === 'processing' && progress < 100) {
                currentTask.innerHTML = `<i class="fas fa-spinner fa-spin me-2"></i>${analysisData.currentTask || 'Processing...'}`;
            } else {
                currentTask.textContent = analysisData.currentTask || 'Waiting...';
            }
        }
        
        console.log(`Progress bar updated: ${progress}% - ${analysisData.currentTask}`);
    }

    updateAnalysisStatistics(cardElement, analysisData) {
        const statsContainer = cardElement.querySelector('.analysis-stats');
        
        if (statsContainer && (analysisData.sitemapCount > 0 || analysisData.totalUrls > 0 || analysisData.relevantUrls > 0)) {
            const sitemapCountElement = cardElement.querySelector('.sitemap-count');
            const totalUrlsElement = cardElement.querySelector('.total-urls');
            const relevantUrlsElement = cardElement.querySelector('.relevant-urls');
            
            if (sitemapCountElement) sitemapCountElement.textContent = analysisData.sitemapCount || 0;
            if (totalUrlsElement) totalUrlsElement.textContent = (analysisData.totalUrls || 0).toLocaleString();
            if (relevantUrlsElement) relevantUrlsElement.textContent = (analysisData.relevantUrls || 0).toLocaleString();
            
            statsContainer.style.display = 'block';
        }
    }

    updateErrorDisplay(cardElement, analysisData) {
        const errorElement = cardElement.querySelector('.error-message');
        
        if (errorElement) {
            if (analysisData.error) {
                errorElement.innerHTML = `<i class="fas fa-exclamation-circle me-2"></i>${analysisData.error}`;
                errorElement.style.display = 'block';
            } else {
                errorElement.style.display = 'none';
            }
        }
    }

    updateResultsDisplay(cardElement, analysisData) {
        const resultsContainer = cardElement.querySelector('.results-container');
        const resultsDiv = cardElement.querySelector('.results');
        
        if (analysisData.results && analysisData.results.length > 0) {
            resultsDiv.innerHTML = '';
            
            analysisData.results.forEach((result, index) => {
                const resultElement = this.createResultElement(result, index);
                resultsDiv.appendChild(resultElement);
            });
            
            resultsContainer.style.display = 'block';
        } else if (analysisData.status === 'completed') {
            resultsDiv.innerHTML = `
                <div class="text-center text-muted py-3">
                    <i class="fas fa-search fa-2x mb-2 opacity-50"></i>
                    <p>No donation recognition pages found for this university.</p>
                </div>
            `;
            resultsContainer.style.display = 'block';
        }
    }

    createResultElement(result, index) {
        const div = document.createElement('div');
        div.className = 'result-item ' + this.getConfidenceClass(result.confidence);
        
        const confidencePercent = Math.round(result.confidence * 100);
        const truncatedUrl = this.truncateUrl(result.url, 80);
        
        div.innerHTML = `
            <div class="d-flex justify-content-between align-items-start mb-2">
                <h6 class="mb-1">
                    <span class="me-2 text-muted small">#${index + 1}</span>
                    <a href="${this.escapeHtml(result.url)}" target="_blank" class="result-url" title="${this.escapeHtml(result.url)}">
                        ${this.escapeHtml(truncatedUrl)}
                        <i class="fas fa-external-link-alt fa-xs ms-1"></i>
                    </a>
                </h6>
                <span class="badge confidence-badge ${this.getConfidenceBadgeClass(result.confidence)}">${confidencePercent}%</span>
            </div>
            <div class="keywords mb-2">
                <small class="text-muted fw-bold">Keywords:</small><br>
                ${result.matchedKeywords.map(keyword => 
                    `<span class="keyword-tag">${this.escapeHtml(keyword)}</span>`
                ).join('')}
            </div>
            <div class="small text-muted url-preview">
                <i class="fas fa-link me-1"></i>
                ${this.escapeHtml(result.url)}
            </div>
        `;
        
        return div;
    }

    // Helper methods
    initializeDonationKeywords() {
        if (this.donationKeywordsTextarea) {
            this.donationKeywordsTextarea.value = this.donationKeywords.join('\n');
            this.updateKeywordCount();
        }
    }

    updateDonationKeywords() {
        if (this.donationKeywordsTextarea) {
            const keywords = this.donationKeywordsTextarea.value
                .split('\n')
                .map(k => k.trim())
                .filter(k => k.length > 0);
            
            this.donationKeywords = keywords;
            this.updateKeywordCount();
            console.log('Updated donation keywords:', this.donationKeywords);
        }
    }

    updateKeywordCount() {
        const count = this.donationKeywords.length;
        const existingInfo = this.donationKeywordsTextarea.parentNode.querySelector('.keyword-count-info');
        
        if (existingInfo) {
            existingInfo.remove();
        }
        
        const countInfo = document.createElement('div');
        countInfo.className = 'keyword-count-info';
        countInfo.textContent = `${count} keyword${count !== 1 ? 's' : ''} configured`;
        this.donationKeywordsTextarea.parentNode.appendChild(countInfo);
    }

    resetDonationKeywords() {
        // Reset to default keywords
        this.donationKeywords = [
            'donation', 'donate', 'giving', 'gift', 'gifts', 'contribute', 'contribution',
            'support', 'fund', 'funding', 'endowment', 'scholarship', 'fellowship',
            'philanthropy', 'philanthropic', 'charitable', 'charity', 'foundation',
            'tribute', 'memorial', 'honor', 'recognition', 'patron', 'benefactor',
            'alumni giving', 'annual fund', 'capital campaign', 'major gifts',
            'planned giving', 'legacy', 'bequest', 'donor', 'sponsors', 'sponsorship',
            'supporter', 'contributor', 'president', 'report', 'impact', 'newsletter',
            'funder', 'partner', 'sustainer', 'circle', 'year', 'review', 'leadership'
        ];
        
        this.initializeDonationKeywords();
        this.showToast('Keywords reset to defaults', 'success');
    }

    setSubmitButtonState(button, disabled) {
        if (!button) return;
        
        button.disabled = disabled;
        if (disabled) {
            button.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Analyzing...';
            button.classList.add('btn-secondary');
            button.classList.remove('btn-primary');
        } else {
            button.innerHTML = '<i class="fas fa-play"></i> Start Analysis';
            button.classList.add('btn-primary');
            button.classList.remove('btn-secondary');
        }
    }

    updateProgress(analysisId, task, progress) {
        console.log(`Progress update for ${analysisId}: ${task} (${progress}%)`);
        const analysisData = this.analysisResults.get(analysisId);
        if (analysisData) {
            analysisData.currentTask = task;
            analysisData.progress = progress;
            this.updateAnalysisDisplay(analysisData);
        }
    }

    updateStats(analysisId, stats) {
        const analysisData = this.analysisResults.get(analysisId);
        if (analysisData) {
            Object.assign(analysisData, stats);
            this.updateAnalysisDisplay(analysisData);
        }
    }

    ensureResultsContainerReady() {
        const emptyMessage = this.resultsContainer.querySelector('.text-center.text-muted');
        if (emptyMessage) {
            emptyMessage.remove();
        }
    }

    clearResults() {
        this.analysisResults.clear();
        this.resultsContainer.innerHTML = `
            <div class="text-center text-muted py-5">
                <i class="fas fa-clipboard-list fa-3x mb-3 opacity-50"></i>
                <p>No analyses completed yet. Start a new analysis to see results here.</p>
            </div>
        `;
    }

    generateId() {
        return 'analysis_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    }

    normalizeUrl(url) {
        if (!url.startsWith('http://') && !url.startsWith('https://')) {
            url = 'https://' + url;
        }
        return url.replace(/\/+$/, ''); // Remove trailing slashes
    }

    isValidUrl(string) {
        try {
            new URL(string);
            return true;
        } catch (_) {
            return false;
        }
    }

    looksLikeSitemap(url) {
        const urlLower = url.toLowerCase();
        return ['sitemap', '.xml'].some(term => urlLower.includes(term));
    }

    truncateUrl(url, maxLength) {
        if (url.length <= maxLength) return url;
        
        const parts = url.split('/');
        if (parts.length > 3) {
            const domain = parts.slice(0, 3).join('/');
            const path = parts.slice(3).join('/');
            
            const availablePathLength = maxLength - domain.length - 3;
            if (availablePathLength > 10) {
                return domain + '/...' + path.slice(-(availablePathLength - 3));
            }
        }
        
        return url.slice(0, maxLength - 3) + '...';
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    getConfidenceClass(confidence) {
        if (confidence >= 0.7) return 'confidence-high';
        if (confidence >= 0.4) return 'confidence-medium';
        return 'confidence-low';
    }

    getConfidenceBadgeClass(confidence) {
        if (confidence >= 0.7) return 'bg-success';
        if (confidence >= 0.4) return 'bg-warning';
        return 'bg-danger';
    }

    showToast(message, type = 'info') {
        const toast = document.createElement('div');
        toast.className = `alert alert-${type === 'error' ? 'danger' : type} alert-dismissible fade show position-fixed`;
        toast.style.cssText = 'top: 20px; right: 20px; z-index: 1050; min-width: 300px; max-width: 500px;';
        
        toast.innerHTML = `
            <div class="d-flex align-items-center">
                <i class="fas fa-${this.getToastIcon(type)} me-2"></i>
                <span>${message}</span>
            </div>
            <button type="button" class="btn-close" data-bs-dismiss="alert"></button>
        `;
        
        document.body.appendChild(toast);
        
        setTimeout(() => {
            if (toast.parentNode) {
                toast.remove();
            }
        }, 5000);
    }

    getToastIcon(type) {
        switch (type) {
            case 'success': return 'check-circle';
            case 'error': return 'exclamation-circle';
            case 'warning': return 'exclamation-triangle';
            default: return 'info-circle';
        }
    }

    showAllLinksInNewTab(analysisId) {
        console.log('Attempting to show all links for analysis:', analysisId);
        
        const analysisData = this.analysisResults.get(analysisId);
        
        if (!analysisData) {
            console.error('No analysis data found for ID:', analysisId);
            this.showToast('Analysis data not found', 'error');
            return;
        }
        
        if (!analysisData.results || analysisData.results.length === 0) {
            console.log('No results found for analysis');
            this.showToast('No results found for this analysis', 'warning');
            return;
        }

        // Sort results by confidence (highest first)
        const sortedResults = analysisData.results
            .slice() // Create a copy to avoid modifying original
            .sort((a, b) => b.confidence - a.confidence);

        // Group results by confidence ranges
        const confidenceGroups = {
            high: [],
            medium: [],
            low: []
        };

        sortedResults.forEach(result => {
            const confidenceClass = this.getConfidenceClass(result.confidence);
            if (confidenceClass.includes('high')) {
                confidenceGroups.high.push(result);
            } else if (confidenceClass.includes('medium')) {
                confidenceGroups.medium.push(result);
            } else {
                confidenceGroups.low.push(result);
            }
        });

        // Create the content for the new tab
        const content = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Donation Links - ${analysisData.universityName}</title>
    <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; margin: 20px; line-height: 1.6; }
        .header { border-bottom: 2px solid #007bff; padding-bottom: 10px; margin-bottom: 20px; }
        .university-name { color: #007bff; margin: 0; }
        .meta-info { color: #6c757d; font-size: 0.9em; margin: 5px 0; }
        .stats { background: #f8f9fa; padding: 15px; border-radius: 5px; margin: 20px 0; }
        .confidence-section { margin: 20px 0; }
        .confidence-header { font-size: 1.2em; font-weight: bold; margin: 15px 0 10px 0; padding: 8px 0; border-bottom: 1px solid #dee2e6; }
        .confidence-header.high { color: #28a745; }
        .confidence-header.medium { color: #ffc107; }
        .confidence-header.low { color: #dc3545; }
        .links-list { font-family: monospace; background: #f8f9fa; padding: 15px; border-radius: 5px; white-space: pre-line; }
        .copy-button { margin: 10px 0; padding: 5px 10px; background: #007bff; color: white; border: none; border-radius: 3px; cursor: pointer; }
        .copy-button:hover { background: #0056b3; }
    </style>
</head>
<body>
    <div class="header">
        <h1 class="university-name">${this.escapeHtml(analysisData.universityName)}</h1>
        <div class="meta-info">University URL: <a href="${this.escapeHtml(analysisData.universityUrl)}" target="_blank">${this.escapeHtml(analysisData.universityUrl)}</a></div>
        <div class="meta-info">Analysis completed: ${new Date().toLocaleString()}</div>
    </div>
    
    <div class="stats">
        <strong>Analysis Results:</strong><br>
        Total donation-related pages found: <strong>${sortedResults.length}</strong><br>
        Confidence threshold used: <strong>${Math.round((analysisData.confidenceThreshold || 0.1) * 100)}%</strong><br>
        Results grouped by confidence level
    </div>
    
    ${this.generateConfidenceSection('High Confidence (70%+)', confidenceGroups.high, 'high')}
    ${this.generateConfidenceSection('Medium Confidence (30-70%)', confidenceGroups.medium, 'medium')}
    ${this.generateConfidenceSection('Low Confidence (<30%)', confidenceGroups.low, 'low')}
    
    <script>
        function copyToClipboard(text) {
            navigator.clipboard.writeText(text).then(() => {
                alert('Links copied to clipboard!');
            }).catch(() => {
                // Fallback for older browsers
                const textArea = document.createElement('textarea');
                textArea.value = text;
                document.body.appendChild(textArea);
                textArea.select();
                document.execCommand('copy');
                document.body.removeChild(textArea);
                alert('Links copied to clipboard!');
            });
        }
    </script>
</body>
</html>`;

        // Open the content in a new tab
        const newTab = window.open('', '_blank');
        if (newTab) {
            newTab.document.write(content);
            newTab.document.close();
            this.showToast(`Opened ${sortedResults.length} links in new tab`, 'success');
        } else {
            this.showToast('Please allow popups to view all links', 'warning');
        }
    }

    generateConfidenceSection(title, results, confidenceClass) {
        if (results.length === 0) {
            return '';
        }

        const linksList = results.map(result => `- ${result.url}`).join('\n');
        const rawLinks = results.map(result => result.url).join('\n');
        const copyText = rawLinks; // Only copy raw links without bullets

        return `
        <div class="confidence-section">
            <div class="confidence-header ${confidenceClass}">${title}</div>
            <button class="copy-button" onclick="copyToClipboard(\`${this.escapeForJS(copyText)}\`)">Copy ${results.length} link${results.length > 1 ? 's' : ''}</button>
            <div class="links-list">${this.escapeHtml(linksList)}</div>
        </div>`;
    }

    escapeForJS(text) {
        return text.replace(/`/g, '\\`').replace(/\$/g, '\\$').replace(/\\/g, '\\\\');
    }
}

// Initialize the standalone analyzer
const analyzer = new StandaloneDonationAnalyzer();

// Export for potential module usage
if (typeof module !== 'undefined' && module.exports) {
    module.exports = StandaloneDonationAnalyzer;
}
