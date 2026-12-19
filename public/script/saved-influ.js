// Global variables
let savedInfluencers = [];
let currentInfluencerToRemove = null;

// Initialize page
document.addEventListener('DOMContentLoaded', function() {
    loadSavedInfluencers();
});

// Load saved influencers from API
async function loadSavedInfluencers() {
    try {
        showLoading(true);
        
        const response = await fetch('/api/get-saved-influencers');
        
        if (!response.ok) {
            throw new Error('Failed to fetch saved influencers');
        }
        
        const data = await response.json();
        savedInfluencers = data;
        
        showLoading(false);
        
        if (savedInfluencers.length === 0) {
            showEmptyState();
        } else {
            renderInfluencers();
        }
        
    } catch (error) {
        console.error('Error loading saved influencers:', error);
        showLoading(false);
        showToast('Error', 'Failed to load saved influencers. Please try again.', 'error');
    }
}

// Show/hide loading state
function showLoading(show) {
    const loadingContainer = document.getElementById('loadingContainer');
    const influencersGrid = document.getElementById('influencersGrid');
    const emptyState = document.getElementById('emptyState');
    
    if (show) {
        loadingContainer.style.display = 'block';
        influencersGrid.style.display = 'none';
        emptyState.style.display = 'none';
    } else {
        loadingContainer.style.display = 'none';
    }
}

// Show empty state
function showEmptyState() {
    const emptyState = document.getElementById('emptyState');
    const influencersGrid = document.getElementById('influencersGrid');
    
    emptyState.style.display = 'block';
    influencersGrid.style.display = 'none';
}

// Render influencer cards
function renderInfluencers() {
    const grid = document.getElementById('influencersGrid');
    const emptyState = document.getElementById('emptyState');
    
    grid.innerHTML = '';
    
    savedInfluencers.forEach(influencer => {
        const card = createInfluencerCard(influencer);
        grid.appendChild(card);
    });
    
    grid.style.display = 'grid';
    emptyState.style.display = 'none';
}

// Create influencer card element
function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
}

function createInfluencerCard(influencer) {
    const card = document.createElement('div');
    card.className = 'influencer-card';
    
    const imageUrl = profileImageUrl(influencer.pic);
    
    card.innerHTML = `
        <div class="card-header">
            <div class="saved-badge">
                <i class="bi bi-bookmark-fill me-1"></i>Saved
            </div>
            <img src="${escapeHtml(imageUrl)}"
                 class="rounded-circle profile-image" 
                 alt="${escapeHtml(influencer.name || "Creator")}"
                 onerror="useDefaultProfileImage(this)">
        </div>
        <div class="card-body">
            <h5 class="card-title">${escapeHtml(influencer.name || "Creator")}</h5>
            <div class="card-text">
                <p><strong>Fields:</strong> ${escapeHtml(influencer.field || "Not specified")}</p>
                <p><strong>City:</strong> ${escapeHtml(influencer.city || "Not specified")}</p>
                <p><strong>Saved:</strong> ${new Date(influencer.saved_at).toLocaleDateString()}</p>
            </div>
            
            ${(influencer.insta || influencer.youtube) ? `
                <div class="social-links">
                    ${influencer.insta ? `
                        <a href="https://instagram.com/${escapeHtml(influencer.insta)}" target="_blank" rel="noopener noreferrer" class="social-btn instagram">
                            <i class="bi bi-instagram"></i> Instagram
                        </a>
                    ` : ''}
                    ${influencer.youtube ? `
                        <a href="https://youtube.com/${escapeHtml(influencer.youtube)}" target="_blank" rel="noopener noreferrer" class="social-btn youtube">
                            <i class="bi bi-youtube"></i> YouTube
                        </a>
                    ` : ''}
                </div>
            ` : ''}
        </div>
        <div class="card-footer">
            <button class="btn btn-primary-action">
                <i class="bi bi-eye me-2"></i>More Details
            </button>
            <button class="btn btn-remove" data-demo-write>
                <i class="bi bi-trash me-2"></i>Remove
            </button>
        </div>
    `;
    
    card.querySelector('.btn-primary-action').addEventListener('click', () => showInfluencerDetails(influencer.emailid));
    card.querySelector('.btn-remove').addEventListener('click', () => confirmRemoveInfluencer(influencer.emailid, influencer.name));
    return card;
}

// Show influencer details in modal
function showInfluencerDetails(emailid) {
    const influencer = savedInfluencers.find(inf => inf.emailid === emailid);
    if (!influencer) return;
    
    const imageUrl = profileImageUrl(influencer.pic);
    
    // Populate modal
    document.getElementById('modalInfluencerName').textContent = influencer.name;
    const modalImage = document.getElementById('modalProfileImage');
    modalImage.onerror = () => useDefaultProfileImage(modalImage);
    modalImage.src = imageUrl;
    modalImage.alt = influencer.name;
    
    const modalInfo = document.getElementById('modalInfo');
    modalInfo.innerHTML = `
        <div class="row">
            <div class="col-md-6">
                <p><strong>Gender:</strong> ${escapeHtml(influencer.gender || 'Not specified')}</p>
                <p><strong>Date of Birth:</strong> ${escapeHtml(influencer.dob || 'Not specified')}</p>
                <p><strong>City:</strong> ${escapeHtml(influencer.city || "Not specified")}</p>
                <p><strong>Contact:</strong> ${escapeHtml(influencer.contact || 'Not specified')}</p>
            </div>
            <div class="col-md-6">
                <p><strong>Fields:</strong> ${escapeHtml(influencer.field || "Not specified")}</p>
                <p><strong>Address:</strong> ${escapeHtml(influencer.address || 'Not specified')}</p>
                <p><strong>Email:</strong> ${escapeHtml(influencer.emailid)}</p>
                <p><strong>Saved:</strong> ${new Date(influencer.saved_at).toLocaleDateString()}</p>
            </div>
        </div>
        
        ${(influencer.insta || influencer.youtube) ? `
            <div class="social-links mt-3">
                ${influencer.insta ? `
                    <a href="https://instagram.com/${escapeHtml(influencer.insta)}" target="_blank" rel="noopener noreferrer" class="social-btn instagram">
                        <i class="bi bi-instagram"></i> Instagram
                    </a>
                ` : ''}
                ${influencer.youtube ? `
                    <a href="https://youtube.com/${escapeHtml(influencer.youtube)}" target="_blank" rel="noopener noreferrer" class="social-btn youtube">
                        <i class="bi bi-youtube"></i> YouTube
                    </a>
                ` : ''}
            </div>
        ` : ''}
        
        ${influencer.otherinfo ? `
            <div class="bio-section">
                <h6><i class="bi bi-person-lines-fill me-2"></i>Bio</h6>
                <p>${escapeHtml(influencer.otherinfo)}</p>
            </div>
        ` : ''}
    `;
    
    // Show modal
    const modal = new bootstrap.Modal(document.getElementById('influencerModal'));
    modal.show();
}

// Confirm removal of influencer
function confirmRemoveInfluencer(emailid, name) {
    currentInfluencerToRemove = emailid;
    document.getElementById('confirmInfluencerName').textContent = name;
    
    const modal = new bootstrap.Modal(document.getElementById('confirmationModal'));
    modal.show();
}

// Handle confirmed removal
document.getElementById('confirmRemoveBtn').addEventListener('click', async function() {
    if (!currentInfluencerToRemove) return;
    
    try {
        const button = this;
        button.disabled = true;
        button.innerHTML = '<i class="bi bi-spinner-border spinner-border-sm me-2"></i>Removing...';
        
        const response = await fetch('/api/remove-saved-influencer', {
            method: 'DELETE',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                iemail: currentInfluencerToRemove
            })
        });
        
        const result = await response.json();
        
        if (response.ok) {
            // Remove from local array
            savedInfluencers = savedInfluencers.filter(inf => inf.emailid !== currentInfluencerToRemove);
            
            // Re-render
            if (savedInfluencers.length === 0) {
                showEmptyState();
            } else {
                renderInfluencers();
            }
            
            showToast('Success', result.message, 'success');
        } else {
            showToast('Error', result.message, 'error');
        }
        
    } catch (error) {
        console.error('Error removing influencer:', error);
        showToast('Error', 'Failed to remove influencer. Please try again.', 'error');
    } finally {
        // Reset button and close modal
        const button = document.getElementById('confirmRemoveBtn');
        button.disabled = false;
        button.innerHTML = '<i class="bi bi-trash me-2"></i>Remove';
        
        const modal = bootstrap.Modal.getInstance(document.getElementById('confirmationModal'));
        modal.hide();
        
        currentInfluencerToRemove = null;
    }
});

// Toast notification function
function showToast(title, message, type) {
    const toastContainer = document.querySelector('.toast-container');
    const toastId = 'toast-' + Date.now();
    
    const bgClass = type === 'success' ? 'bg-success' : 'bg-danger';
    
    const toastHtml = `
        <div id="${toastId}" class="toast align-items-center text-white ${bgClass} border-0" role="alert" aria-live="assertive" aria-atomic="true">
            <div class="d-flex">
                <div class="toast-body">
                    <strong>${title}:</strong> ${message}
                </div>
                <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast" aria-label="Close"></button>
            </div>
        </div>
    `;
    
    toastContainer.insertAdjacentHTML('beforeend', toastHtml);
    
    const toastElement = document.getElementById(toastId);
    const toast = new bootstrap.Toast(toastElement, {
        autohide: true,
        delay: 3000
    });
    
    toast.show();
    
    // Remove from DOM after hide
    toastElement.addEventListener('hidden.bs.toast', function() {
        toastElement.remove();
    });
}

// Handle image loading errors - updated to use placeholder
document.addEventListener('error', function(e) {
    if (e.target.tagName === 'IMG') {
        e.target.src = 'https://via.placeholder.com/150x150/6c757d/ffffff?text=No+Image';
    }
}, true);
