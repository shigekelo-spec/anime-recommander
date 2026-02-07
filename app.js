// === AnimeMatch - Recommendation Engine ===

const JIKAN_BASE = 'https://api.jikan.moe/v4';

// Rate limiter for Jikan API (max 3 req/sec)
const rateLimiter = {
    queue: [],
    processing: false,
    lastCall: 0,
    minDelay: 350, // ~3 requests per second

    async enqueue(fn) {
        return new Promise((resolve, reject) => {
            this.queue.push({ fn, resolve, reject });
            this.process();
        });
    },

    async process() {
        if (this.processing || this.queue.length === 0) return;
        this.processing = true;

        const { fn, resolve, reject } = this.queue.shift();
        const now = Date.now();
        const wait = Math.max(0, this.minDelay - (now - this.lastCall));

        await new Promise(r => setTimeout(r, wait));
        this.lastCall = Date.now();

        try {
            const result = await fn();
            resolve(result);
        } catch (err) {
            reject(err);
        }

        this.processing = false;
        this.process();
    }
};

async function jikanFetch(endpoint) {
    return rateLimiter.enqueue(async () => {
        const res = await fetch(`${JIKAN_BASE}${endpoint}`);
        if (res.status === 429) {
            // Rate limited - wait and retry once
            await new Promise(r => setTimeout(r, 1500));
            const retry = await fetch(`${JIKAN_BASE}${endpoint}`);
            if (!retry.ok) throw new Error(`Jikan API error: ${retry.status}`);
            return retry.json();
        }
        if (!res.ok) throw new Error(`Jikan API error: ${res.status}`);
        return res.json();
    });
}

// === State ===
const state = {
    selectedAnimes: [], // Array of anime objects
    recommendations: [], // Array of {anime, score, reasons}
    animeCache: new Map(), // Cache full anime details
    searchTimeout: null,
};

// === DOM Elements ===
const els = {
    searchInput: document.getElementById('search-input'),
    searchResults: document.getElementById('search-results'),
    selectedSection: document.getElementById('selected-section'),
    selectedAnimes: document.getElementById('selected-animes'),
    selectedCount: document.getElementById('selected-count'),
    recommendBtn: document.getElementById('recommend-btn'),
    loading: document.getElementById('loading'),
    recoSection: document.getElementById('recommendations-section'),
    recoGrid: document.getElementById('recommendations-grid'),
    recoBasedOn: document.getElementById('reco-based-on'),
    modal: document.getElementById('anime-modal'),
    modalClose: document.getElementById('modal-close'),
    modalImg: document.getElementById('modal-img'),
    modalTitle: document.getElementById('modal-title'),
    modalScore: document.getElementById('modal-score'),
    modalType: document.getElementById('modal-type'),
    modalEpisodes: document.getElementById('modal-episodes'),
    modalStatus: document.getElementById('modal-status'),
    modalGenres: document.getElementById('modal-genres'),
    modalSynopsis: document.getElementById('modal-synopsis'),
    modalCompatibility: document.getElementById('modal-compatibility'),
    modalCompatFill: document.getElementById('modal-compat-fill'),
    modalCompatText: document.getElementById('modal-compat-text'),
};

// === Search ===
els.searchInput.addEventListener('input', (e) => {
    const query = e.target.value.trim();
    clearTimeout(state.searchTimeout);

    if (query.length < 2) {
        els.searchResults.classList.add('hidden');
        return;
    }

    state.searchTimeout = setTimeout(() => searchAnime(query), 400);
});

// Close search results when clicking outside
document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-container')) {
        els.searchResults.classList.add('hidden');
    }
});

async function searchAnime(query) {
    try {
        const data = await jikanFetch(`/anime?q=${encodeURIComponent(query)}&limit=10&sfw=true`);
        renderSearchResults(data.data || []);
    } catch (err) {
        console.error('Search error:', err);
        els.searchResults.innerHTML = '<div class="search-no-results">Erreur de recherche. R\u00e9essayez.</div>';
        els.searchResults.classList.remove('hidden');
    }
}

function renderSearchResults(animes) {
    if (animes.length === 0) {
        els.searchResults.innerHTML = '<div class="search-no-results">Aucun r\u00e9sultat trouv\u00e9</div>';
        els.searchResults.classList.remove('hidden');
        return;
    }

    const selectedIds = new Set(state.selectedAnimes.map(a => a.mal_id));

    els.searchResults.innerHTML = animes.map(anime => {
        const isSelected = selectedIds.has(anime.mal_id);
        const genres = (anime.genres || []).map(g => g.name).join(', ');
        const score = anime.score ? `<span class="score-star">\u2605</span> ${anime.score}` : '';
        const year = anime.year || (anime.aired?.prop?.from?.year) || '';
        const meta = [score, genres, year].filter(Boolean).join(' \u00b7 ');

        return `
            <div class="search-result-item ${isSelected ? 'already-selected' : ''}"
                 data-id="${anime.mal_id}">
                <img class="search-result-img"
                     src="${anime.images?.jpg?.small_image_url || ''}"
                     alt="${escapeHtml(anime.title)}"
                     loading="lazy">
                <div class="search-result-info">
                    <div class="search-result-title">${escapeHtml(anime.title)}</div>
                    <div class="search-result-meta">${meta}</div>
                </div>
            </div>
        `;
    }).join('');

    // Store anime data for selection
    els.searchResults._animeData = new Map(animes.map(a => [a.mal_id, a]));
    els.searchResults.classList.remove('hidden');
}

els.searchResults.addEventListener('click', (e) => {
    const item = e.target.closest('.search-result-item');
    if (!item || item.classList.contains('already-selected')) return;

    const id = parseInt(item.dataset.id);
    const anime = els.searchResults._animeData?.get(id);
    if (anime) {
        addSelectedAnime(anime);
        els.searchResults.classList.add('hidden');
        els.searchInput.value = '';
    }
});

// === Selected Animes ===
function addSelectedAnime(anime) {
    if (state.selectedAnimes.some(a => a.mal_id === anime.mal_id)) return;
    if (state.selectedAnimes.length >= 10) return; // Limit to 10

    state.selectedAnimes.push(anime);
    state.animeCache.set(anime.mal_id, anime);
    updateSelectedUI();
}

function removeSelectedAnime(malId) {
    state.selectedAnimes = state.selectedAnimes.filter(a => a.mal_id !== malId);
    updateSelectedUI();
}

function updateSelectedUI() {
    const count = state.selectedAnimes.length;

    els.selectedCount.textContent = count;
    els.recommendBtn.disabled = count === 0;

    if (count === 0) {
        els.selectedSection.classList.add('hidden');
        return;
    }

    els.selectedSection.classList.remove('hidden');

    els.selectedAnimes.innerHTML = state.selectedAnimes.map(anime => `
        <div class="selected-chip">
            <img src="${anime.images?.jpg?.small_image_url || ''}"
                 alt="${escapeHtml(anime.title)}">
            <span class="chip-name">${escapeHtml(anime.title)}</span>
            <button class="chip-remove" data-id="${anime.mal_id}">&times;</button>
        </div>
    `).join('');
}

els.selectedAnimes.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip-remove');
    if (btn) {
        removeSelectedAnime(parseInt(btn.dataset.id));
    }
});

// === Recommendation Engine ===
els.recommendBtn.addEventListener('click', getRecommendations);

async function getRecommendations() {
    if (state.selectedAnimes.length === 0) return;

    els.loading.classList.remove('hidden');
    els.recoSection.classList.add('hidden');
    els.recommendBtn.disabled = true;

    try {
        // Collect genres and themes from selected animes
        const selectedGenres = new Map(); // genre_id -> count
        const selectedThemes = new Map();

        for (const anime of state.selectedAnimes) {
            for (const g of (anime.genres || [])) {
                selectedGenres.set(g.mal_id, (selectedGenres.get(g.mal_id) || 0) + 1);
            }
            for (const t of (anime.themes || [])) {
                selectedThemes.set(t.mal_id, (selectedThemes.get(t.mal_id) || 0) + 1);
            }
        }

        // Fetch recommendations for each selected anime
        const allRecos = new Map(); // mal_id -> {anime, votes, sources}

        const recoPromises = state.selectedAnimes.map(async (anime) => {
            try {
                const data = await jikanFetch(`/anime/${anime.mal_id}/recommendations`);
                return { sourceId: anime.mal_id, recommendations: data.data || [] };
            } catch (err) {
                console.warn(`Failed to get recommendations for ${anime.title}:`, err);
                return { sourceId: anime.mal_id, recommendations: [] };
            }
        });

        const results = await Promise.all(recoPromises);

        const selectedIds = new Set(state.selectedAnimes.map(a => a.mal_id));

        for (const { sourceId, recommendations } of results) {
            for (const reco of recommendations) {
                const entry = reco.entry;
                if (!entry || selectedIds.has(entry.mal_id)) continue;

                if (allRecos.has(entry.mal_id)) {
                    const existing = allRecos.get(entry.mal_id);
                    existing.votes += reco.votes || 1;
                    existing.sourceCount += 1;
                } else {
                    allRecos.set(entry.mal_id, {
                        anime: entry,
                        votes: reco.votes || 1,
                        sourceCount: 1,
                    });
                }
            }
        }

        // Fetch detailed info for top candidates to calculate genre-based scores
        const candidates = Array.from(allRecos.values())
            .sort((a, b) => (b.sourceCount * 10 + b.votes) - (a.sourceCount * 10 + a.votes))
            .slice(0, 30); // Top 30 candidates

        // Fetch details for each candidate
        const detailPromises = candidates.map(async (candidate) => {
            try {
                if (state.animeCache.has(candidate.anime.mal_id)) {
                    return state.animeCache.get(candidate.anime.mal_id);
                }
                const data = await jikanFetch(`/anime/${candidate.anime.mal_id}`);
                if (data.data) {
                    state.animeCache.set(candidate.anime.mal_id, data.data);
                    return data.data;
                }
                return null;
            } catch {
                return null;
            }
        });

        const detailedAnimes = await Promise.all(detailPromises);

        // Score each recommendation
        const scored = [];
        const totalSelected = state.selectedAnimes.length;

        for (let i = 0; i < candidates.length; i++) {
            const candidate = candidates[i];
            const detail = detailedAnimes[i];
            if (!detail) continue;

            // Score components (each 0-100 range, then weighted)
            let score = 0;

            // 1. Source overlap: how many of user's selected animes recommend this (40% weight)
            const sourceScore = (candidate.sourceCount / totalSelected) * 100;
            score += sourceScore * 0.40;

            // 2. Community votes (20% weight)
            const maxVotes = Math.max(...candidates.map(c => c.votes), 1);
            const voteScore = (candidate.votes / maxVotes) * 100;
            score += voteScore * 0.20;

            // 3. Genre overlap (30% weight)
            const animeGenres = (detail.genres || []).map(g => g.mal_id);
            const animeThemes = (detail.themes || []).map(t => t.mal_id);
            let genreMatchScore = 0;
            let genreTotal = 0;

            for (const gId of animeGenres) {
                if (selectedGenres.has(gId)) {
                    genreMatchScore += selectedGenres.get(gId);
                }
                genreTotal++;
            }
            for (const tId of animeThemes) {
                if (selectedThemes.has(tId)) {
                    genreMatchScore += selectedThemes.get(tId) * 0.5;
                }
                genreTotal++;
            }

            const maxGenreScore = totalSelected * Math.max(genreTotal, 1);
            const genreScore = Math.min((genreMatchScore / maxGenreScore) * 100 * 2, 100);
            score += genreScore * 0.30;

            // 4. MAL score bonus (10% weight)
            const malScore = detail.score ? (detail.score / 10) * 100 : 50;
            score += malScore * 0.10;

            // Clamp to 0-99 range
            score = Math.min(Math.round(score), 99);
            score = Math.max(score, 10);

            scored.push({
                anime: detail,
                compatibilityScore: score,
                sourceCount: candidate.sourceCount,
                votes: candidate.votes,
            });
        }

        // Sort by compatibility score
        scored.sort((a, b) => b.compatibilityScore - a.compatibilityScore);

        state.recommendations = scored.slice(0, 20);
        renderRecommendations();

    } catch (err) {
        console.error('Recommendation error:', err);
        alert('Une erreur est survenue. Veuillez r\u00e9essayer.');
    } finally {
        els.loading.classList.add('hidden');
        els.recommendBtn.disabled = false;
    }
}

function renderRecommendations() {
    if (state.recommendations.length === 0) {
        els.recoGrid.innerHTML = '<p style="grid-column:1/-1;text-align:center;color:var(--text-muted)">Aucune recommandation trouv\u00e9e. Essayez de s\u00e9lectionner d\'autres animes.</p>';
        els.recoSection.classList.remove('hidden');
        return;
    }

    els.recoBasedOn.textContent = state.selectedAnimes.length;

    els.recoGrid.innerHTML = state.recommendations.map(({ anime, compatibilityScore }) => {
        const genres = (anime.genres || []).slice(0, 3);
        const scoreClass = compatibilityScore >= 70 ? 'high' : compatibilityScore >= 40 ? 'medium' : 'low';
        const malScore = anime.score ? `\u2605 ${anime.score}` : '';

        return `
            <div class="anime-card" data-id="${anime.mal_id}">
                <div class="anime-card-image">
                    <img src="${anime.images?.jpg?.large_image_url || anime.images?.jpg?.image_url || ''}"
                         alt="${escapeHtml(anime.title)}"
                         loading="lazy">
                    <div class="compatibility-badge ${scoreClass}">
                        ${compatibilityScore}%
                    </div>
                    ${malScore ? `<div class="anime-card-score">${malScore}</div>` : ''}
                </div>
                <div class="anime-card-body">
                    <div class="anime-card-title">${escapeHtml(anime.title)}</div>
                    <div class="anime-card-genres">
                        ${genres.map(g => `<span class="genre-tag">${escapeHtml(g.name)}</span>`).join('')}
                    </div>
                </div>
            </div>
        `;
    }).join('');

    els.recoSection.classList.remove('hidden');

    // Smooth scroll to recommendations
    els.recoSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// === Card Click -> Modal ===
els.recoGrid.addEventListener('click', (e) => {
    const card = e.target.closest('.anime-card');
    if (!card) return;

    const id = parseInt(card.dataset.id);
    const reco = state.recommendations.find(r => r.anime.mal_id === id);
    if (reco) {
        openModal(reco.anime, reco.compatibilityScore);
    }
});

function openModal(anime, compatibilityScore) {
    els.modalImg.src = anime.images?.jpg?.large_image_url || anime.images?.jpg?.image_url || '';
    els.modalImg.alt = anime.title;
    els.modalTitle.textContent = anime.title;

    els.modalScore.textContent = anime.score ? `\u2605 ${anime.score}` : 'N/A';
    els.modalType.textContent = anime.type || '';
    els.modalEpisodes.textContent = anime.episodes ? `${anime.episodes} \u00e9pisodes` : '';
    els.modalStatus.textContent = anime.status || '';

    els.modalGenres.innerHTML = (anime.genres || [])
        .concat(anime.themes || [])
        .map(g => `<span class="genre-tag">${escapeHtml(g.name)}</span>`)
        .join('');

    els.modalSynopsis.textContent = anime.synopsis || 'Synopsis non disponible.';

    if (compatibilityScore !== undefined) {
        els.modalCompatibility.classList.remove('hidden');
        els.modalCompatFill.style.width = `${compatibilityScore}%`;
        els.modalCompatText.textContent = `${compatibilityScore}% compatible`;
    } else {
        els.modalCompatibility.classList.add('hidden');
    }

    els.modal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
}

function closeModal() {
    els.modal.classList.add('hidden');
    document.body.style.overflow = '';
}

els.modalClose.addEventListener('click', closeModal);
document.querySelector('.modal-overlay').addEventListener('click', closeModal);
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
});

// === Utility ===
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}
