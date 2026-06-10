class Toast {
    static show(message, type = 'info') {
        const container = document.getElementById('toast-container');
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        
        let icon = '';
        if (type === 'success') icon = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`;
        if (type === 'error') icon = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>`;

        toast.innerHTML = `${icon} <span>${message}</span>`;
        container.appendChild(toast);

        setTimeout(() => {
            toast.style.animation = 'fadeOut 0.3s ease forwards';
            setTimeout(() => toast.remove(), 300);
        }, 4000);
    }
}

// Global Loading Functions
window.showLoading = function(text) {
    document.getElementById('loading-text').innerText = text;
    document.getElementById('loading-overlay').classList.remove('hidden');
};

window.hideLoading = function() {
    document.getElementById('loading-overlay').classList.add('hidden');
};

document.addEventListener('DOMContentLoaded', () => {
    const tabs = document.querySelectorAll('.tab-btn');
    const contents = document.querySelectorAll('.tab-content');

    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            const targetId = tab.getAttribute('data-target');
            
            tabs.forEach(t => t.classList.remove('active'));
            contents.forEach(c => c.classList.remove('active'));
            
            tab.classList.add('active');
            document.getElementById(targetId).classList.add('active');

            if(targetId === 'tab-map' && typeof window.mapInstance !== 'undefined') {
                setTimeout(() => window.mapInstance.invalidateSize(), 100);
            }
        });
    });

    const utmSelect = document.getElementById('utm-zone');
    if (utmSelect) {
        for (let i = 1; i <= 60; i++) {
            const nOption = new Option(`Zone ${i} North`, `${i}N`);
            const sOption = new Option(`Zone ${i} South`, `${i}S`);
            if(i === 49) sOption.selected = true; // Default Indonesia
            utmSelect.add(nOption);
            utmSelect.add(sOption);
        }
    }
    // Obfuscate Email untuk mencegah spam bot
    const contactLink = document.getElementById('contact-link');
    if (contactLink) {
        contactLink.addEventListener('click', (e) => {
            e.preventDefault();
            const user = 'ahmadfauzan2351';
            const domain = 'gmail.com';
            window.location.href = `mailto:${user}@${domain}`;
        });
    }
});

function setupDropzone(dropzoneId, inputId, onFileCallback) {
    const dropzone = document.getElementById(dropzoneId);
    const input = document.getElementById(inputId);

    if(!dropzone || !input) return;

    input.addEventListener('change', (e) => {
        if(e.target.files.length > 0) onFileCallback(e.target.files[0]);
    });

    dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.classList.add('dragover');
    });

    dropzone.addEventListener('dragleave', () => {
        dropzone.classList.remove('dragover');
    });

    dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
        if(e.dataTransfer.files.length > 0) {
            onFileCallback(e.dataTransfer.files[0]);
        }
    });
}


// ─── GEO NEWS FETCHER ────────────────────────────────────────────────────────

const GIS_NEWS_SOURCES = [
    { name: 'GIS Lounge',    rss: 'https://www.gislounge.com/feed/',       color: '#2563EB' },
    { name: 'GIS Geography', rss: 'https://gisgeography.com/feed/',        color: '#10B981' },
    { name: 'Esri Blog',     rss: 'https://www.esri.com/arcgis-blog/feed/', color: '#7C3AED' }
];

function getNewsPlaceholderSvg(sourceName, color) {
    const initials = sourceName.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="160" viewBox="0 0 300 160"><rect width="300" height="160" fill="#F1F5F9"/><rect x="0" y="0" width="300" height="4" fill="${color}"/><circle cx="150" cy="72" r="28" fill="${color}" opacity="0.12"/><text x="150" y="78" font-family="Inter,sans-serif" font-size="18" font-weight="700" fill="${color}" text-anchor="middle" opacity="0.7">${initials}</text><text x="150" y="105" font-family="Inter,sans-serif" font-size="10" fill="#94A3B8" text-anchor="middle">Geospatial News</text></svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function renderNewsSkeletons(container, count = 6) {
    let html = '';
    for (let i = 0; i < count; i++) {
        html += `<div class="news-card news-skeleton"><div class="news-img news-skeleton-img"></div><div class="news-text"><div class="news-skeleton-line" style="width:90%"></div><div class="news-skeleton-line" style="width:65%"></div><div class="news-skeleton-line" style="width:40%;margin-top:auto"></div></div></div>`;
    }
    container.innerHTML = html;
}

function renderNewsError(container) {
    container.innerHTML = `<div class="news-error"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#94A3B8" stroke-width="1.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><circle cx="12" cy="16" r="0.5" fill="#94A3B8" stroke="none"/></svg><p>Berita tidak dapat dimuat saat ini.</p><button class="btn-secondary" style="font-size:0.8rem;padding:0.4rem 1rem;" onclick="loadGeoNews()">Coba Lagi</button></div>`;
}

function parseRssXml(xmlString, source) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlString, 'text/xml');
    if (doc.querySelector('parsererror')) throw new Error('XML parse error');
    const items = [...doc.querySelectorAll('item')].slice(0, 3);
    if (!items.length) throw new Error('No items');

    return items.map(item => {
        const getText = tag => item.querySelector(tag)?.textContent?.trim() || '';
        const link    = getText('link') || '#';
        const title   = getText('title')
            .replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#039;/g,"'");
        const pubDate = getText('pubDate') || '';

        const mediaUrl  = item.querySelector('media\\:thumbnail,media\\:content')?.getAttribute('url') || '';
        const enclosure = item.querySelector('enclosure[type^="image"]')?.getAttribute('url') || '';
        let contentImg  = '';
        const content   = getText('content\\:encoded') || getText('description');
        const imgMatch  = content.match(/<img[^>]+src=["']([^"']+)["']/i);
        if (imgMatch) contentImg = imgMatch[1];
        const imgUrl = mediaUrl || enclosure || contentImg || getNewsPlaceholderSvg(source.name, source.color);

        let dateStr = '';
        try { dateStr = new Date(pubDate).toLocaleDateString('id-ID', { day:'numeric', month:'short', year:'numeric' }); }
        catch(e) { dateStr = pubDate; }

        return { title, link, imgUrl, dateStr, pubDate, _source: source };
    });
}

async function fetchRssSource(source) {
    const proxyUrl = `https://api.allorigins.win/get?url=${encodeURIComponent(source.rss)}`;
    const res = await fetch(proxyUrl, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (!json.contents) throw new Error('Empty response');
    return parseRssXml(json.contents, source);
}

function buildNewsCard(item) {
    const { _source, title, link, imgUrl, dateStr } = item;
    const fallback = getNewsPlaceholderSvg(_source.name, _source.color);
    return `<a href="${link}" target="_blank" rel="noopener noreferrer" class="news-card"><div class="news-img" style="background-image:url('${imgUrl}')" onerror="this.style.backgroundImage='url(${fallback})'"></div><div class="news-text"><span class="news-source-tag" style="--tag-color:${_source.color}">${_source.name}</span><h4>${title}</h4><span class="news-date">${dateStr}</span></div></a>`;
}

async function loadGeoNews() {
    const container = document.getElementById('news-grid');
    if (!container) return;

    renderNewsSkeletons(container, 6);

    const results = await Promise.allSettled(GIS_NEWS_SOURCES.map(fetchRssSource));
    const allArticles = [];
    results.forEach(r => { if (r.status === 'fulfilled') allArticles.push(...r.value); });

    if (!allArticles.length) { renderNewsError(container); return; }

    allArticles.sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));
    const top6 = allArticles.slice(0, 6);

    const sourceLabel = document.getElementById('news-source-label');
    if (sourceLabel) {
        sourceLabel.textContent = [...new Set(top6.map(a => a._source.name))].join(' · ');
    }

    container.innerHTML = top6.map(buildNewsCard).join('');
}

document.addEventListener('DOMContentLoaded', loadGeoNews);