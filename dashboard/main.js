import './style.css';

// Target Objects Configuration
const TARGET_OBJECTS = {
    'person': { id: 'person', title: 'User Present', icon: '👤', color: '#00ff88', message: 'System engaged. Monitoring active.' },
    'cell phone': { id: 'cell-phone', title: 'Distraction Alert', icon: '📱', color: '#ff3b3b', message: 'Mobile device detected. Maintain focus.' },
    'bottle': { id: 'bottle', title: 'Hydration Tracker', icon: '💧', color: '#00e5ff', message: 'Water source identified. Stay hydrated!' },
    'laptop': { id: 'laptop', title: 'Coding Mode', icon: '💻', color: '#b300ff', message: 'Workstation ready. Optimizing environment.' },
    'book': { id: 'book', title: 'Study Session', icon: '📚', color: '#ffc400', message: 'Reading material found. Focus timer started.' },
    'cup': { id: 'cup', title: 'Break Reminder', icon: '☕', color: '#ff7b00', message: 'Beverage detected. Consider a short break.' }
};

const CONFIDENCE_THRESHOLD = 0.6;
const DETECTION_DURATION_REQ = 500; // Require 500ms continuous detection

// State
let model = null;
let isDetecting = true;
let showBoxes = true;
let lastFrameTime = 0;
let frameCount = 0;
let fps = 0;
let activeDetections = {}; // { objectClass: { firstSeen: timestamp, lastSeen: timestamp, isActive: false } }
let history = [];

// DOM Elements
const webcam = document.getElementById('webcam');
const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const loadingScreen = document.getElementById('loading-screen');
const appContent = document.getElementById('app-content');
const webcamStatus = document.getElementById('webcam-status');
const webcamIndicator = document.getElementById('webcam-status-indicator');
const modelStatus = document.getElementById('model-status');
const detectedCountEl = document.getElementById('detected-count');
const fpsDisplay = document.getElementById('fps-display');
const togglePauseBtn = document.getElementById('toggle-pause');
const toggleBoxesBtn = document.getElementById('toggle-boxes');
const activeActionsContainer = document.getElementById('active-actions');
const historyList = document.getElementById('detection-history');

// Initialize
async function init() {
    try {
        await setupWebcam();
        webcamStatus.innerText = 'Connected';
        webcamIndicator.classList.add('active');

        // Load Model
        // tf and cocoSsd are available via global scripts in index.html
        model = await cocoSsd.load();
        modelStatus.innerText = 'COCO-SSD Loaded';
        
        // Hide loading, show app
        loadingScreen.classList.add('hidden');
        appContent.classList.remove('hidden');

        // Start detection loop
        detectFrame();
    } catch (e) {
        console.error(e);
        document.getElementById('loading-text').innerText = 'Error initializing: ' + e.message;
    }
}

async function setupWebcam() {
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ 
            video: { facingMode: 'user', width: 640, height: 480 } 
        });
        webcam.srcObject = stream;
        return new Promise((resolve) => {
            webcam.onloadedmetadata = () => {
                canvas.width = webcam.videoWidth;
                canvas.height = webcam.videoHeight;
                resolve();
            };
        });
    } else {
        throw new Error('Webcam not supported');
    }
}

// Main Detection Loop
async function detectFrame(timestamp) {
    if (!isDetecting) {
        requestAnimationFrame(detectFrame);
        return;
    }

    // Calculate FPS
    if (timestamp) {
        frameCount++;
        if (timestamp - lastFrameTime >= 1000) {
            fps = frameCount;
            frameCount = 0;
            lastFrameTime = timestamp;
            fpsDisplay.innerText = fps;
        }
    }

    if (model && webcam.readyState === 4) {
        const predictions = await model.detect(webcam);
        processDetections(predictions, timestamp || performance.now());
    }

    requestAnimationFrame(detectFrame);
}

function processDetections(predictions, currentTimestamp) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Filter by confidence completely
    let validPredictions = predictions
        .filter(p => p.score > CONFIDENCE_THRESHOLD)
        .sort((a, b) => b.score - a.score);

    // Top 3 objects
    const top3 = validPredictions.slice(0, 3);
    const top3Classes = new Set(top3.map(p => p.class));
    detectedCountEl.innerText = validPredictions.length;

    let currentlyDetectedClasses = new Set(validPredictions.map(p => p.class));

    // Update active logic and draw
    validPredictions.forEach(pred => {
        const objClass = pred.class;
        const isTop3 = top3Classes.has(objClass);
        const config = TARGET_OBJECTS[objClass];
        
        // Default color for non-target objects
        const drawColor = config ? config.color : (isTop3 ? '#ffffff' : '#555555');

        // Draw boxes
        if (showBoxes) {
            drawBoundingBox(pred, drawColor, isTop3);
        }

        // Logic for continuous detection smoothing (only for target objects)
        if (config) {
            if (!activeDetections[objClass]) {
                activeDetections[objClass] = { firstSeen: currentTimestamp, lastSeen: currentTimestamp, isActive: false };
            } else {
                activeDetections[objClass].lastSeen = currentTimestamp;
                const duration = currentTimestamp - activeDetections[objClass].firstSeen;
                if (duration > DETECTION_DURATION_REQ && !activeDetections[objClass].isActive) {
                    activateObject(objClass);
                    activeDetections[objClass].isActive = true;
                }
            }
        }
    });

    // Handle disappears (cleanup objects not seen recently)
    // Debounce disappearance by e.g. 500ms
    Object.keys(activeDetections).forEach(objClass => {
        if (!currentlyDetectedClasses.has(objClass) || !top3Classes.has(objClass)) {
            // we might want it to stay if it's not top 3? Actually let's just use currentlyDetectedClasses
            // so we don't drop it if it drops to 4th place. But let's check `currentlyDetectedClasses.has(objClass)`
            if (!currentlyDetectedClasses.has(objClass)) {
                const timeSinceLastSeen = currentTimestamp - activeDetections[objClass].lastSeen;
                if (timeSinceLastSeen > 1000) { // 1 second debounce before removing
                    if (activeDetections[objClass].isActive) {
                        deactivateObject(objClass);
                    }
                    delete activeDetections[objClass];
                }
            }
        }
    });
}

function drawBoundingBox(prediction, color, isHighlighted) {
    const [x, y, width, height] = prediction.bbox;
    
    // Draw Box
    ctx.beginPath();
    ctx.rect(x, y, width, height);
    ctx.lineWidth = isHighlighted ? 3 : 1;
    ctx.strokeStyle = color;
    if (isHighlighted) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 10;
    } else {
        ctx.shadowBlur = 0;
    }
    ctx.stroke();

    // Draw Label bg
    ctx.shadowBlur = 0;
    ctx.fillStyle = color;
    const text = `${prediction.class} ${(prediction.score * 100).toFixed(1)}%`;
    ctx.font = isHighlighted ? 'bold 16px Outfit, sans-serif' : '14px Outfit, sans-serif';
    const textWidth = ctx.measureText(text).width;
    ctx.fillRect(x, y - (isHighlighted ? 24 : 20), textWidth + 10, isHighlighted ? 24 : 20);

    // Draw Text
    ctx.fillStyle = '#000';
    ctx.fillText(text, x + 5, y - 6);
}

function activateObject(objClass) {
    const config = TARGET_OBJECTS[objClass];
    
    // Check if card already exists
    if (!document.getElementById(`card-${config.id}`)) {
        const card = document.createElement('div');
        card.className = `action-card card-${config.id}`;
        card.id = `card-${config.id}`;
        card.innerHTML = `
            <div class="action-icon">${config.icon}</div>
            <div class="action-details">
                <h4>${config.title}</h4>
                <p>${config.message}</p>
            </div>
        `;
        
        // Remove empty state if present
        const emptyState = activeActionsContainer.querySelector('.empty-state');
        if (emptyState) emptyState.remove();

        activeActionsContainer.appendChild(card);
        addToHistory(`Detected ${objClass}`);
    }
}

function deactivateObject(objClass) {
    const config = TARGET_OBJECTS[objClass];
    const card = document.getElementById(`card-${config.id}`);
    if (card) {
        card.style.animation = 'none'; // reset
        // simple fade out
        card.style.transition = 'opacity 0.4s ease, transform 0.4s ease';
        card.style.opacity = '0';
        card.style.transform = 'translateX(50px)';
        setTimeout(() => {
            if(card.parentNode) card.remove();
            if (activeActionsContainer.children.length === 0) {
                activeActionsContainer.innerHTML = '<div class="placeholder-text empty-state">Awaiting object interactions...</div>';
            }
        }, 400);
        addToHistory(`Lost track of ${objClass}`);
    }
}

function addToHistory(message) {
    const time = new Date().toLocaleTimeString();
    history.unshift({ time, message });
    if (history.length > 20) history.pop();
    
    historyList.innerHTML = history.map(item => `
        <li class="history-item">
            <span>${item.message}</span>
            <span>${item.time}</span>
        </li>
    `).join('');
}

// Event Listeners
togglePauseBtn.addEventListener('click', () => {
    isDetecting = !isDetecting;
    togglePauseBtn.innerText = isDetecting ? 'Pause Detection' : 'Resume Detection';
    togglePauseBtn.classList.toggle('active', !isDetecting);
    if (!isDetecting) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        detectedCountEl.innerText = '0';
    }
});

toggleBoxesBtn.addEventListener('click', () => {
    showBoxes = !showBoxes;
    toggleBoxesBtn.innerText = showBoxes ? 'Hide Bounding Boxes' : 'Show Bounding Boxes';
    toggleBoxesBtn.classList.toggle('active', !showBoxes);
    if (!showBoxes) ctx.clearRect(0, 0, canvas.width, canvas.height);
});

// Start
init();
