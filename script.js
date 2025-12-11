// ==========================================
// 全域變數
// ==========================================
let currentMode = '';    
let remainingCount = 0;
let currentPrizeImg = '';
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const CELL_HEIGHT = 90; 
const NUM_LOOPS = 20; 

// 音效控制開關 (瀏覽器政策要求使用者互動後才能播放聲音)
let audioEnabled = false;

document.addEventListener("DOMContentLoaded", () => {
    createSnowflakes();
    initReels();
    initCheck();

    // 點擊任意處開啟音效 (解決瀏覽器自動播放限制)
    document.body.addEventListener('click', enableAudio, { once: true });
});

function enableAudio() {
    audioEnabled = true;
    const bgm = document.getElementById('snd-bgm');
    if(bgm) {
        bgm.volume = 0.3; // 背景音樂小聲一點
        bgm.play().catch(e => console.log("BGM autoplay blocked"));
    }
}

function playSound(id) {
    if (!audioEnabled) return;
    const sound = document.getElementById(id);
    if (sound) {
        sound.currentTime = 0; // 每次重頭播放
        sound.play().catch(e => console.log("Sound play error", e));
    }
}

// ==========================================
// 1. 初始化滾輪
// ==========================================
function initReels() {
    for (let i = 0; i < 6; i++) {
        const strip = document.getElementById(`reel-${i}`);
        let content = '';
        for (let loop = 0; loop < NUM_LOOPS; loop++) {
            for (let num = 0; num <= 9; num++) {
                content += `<div class="reel-cell">${num}</div>`;
            }
        }
        for (let num = 0; num <= 9; num++) {
            content += `<div class="reel-cell">${num}</div>`;
        }
        strip.innerHTML = content;
        strip.style.transform = `translateY(0px)`;
    }
}

// ==========================================
// 2. 初始化檢查
// ==========================================
async function initCheck() {
    document.getElementById('winners-grid-area').innerHTML = ''; 
    document.getElementById('grand-image-modal').classList.add('hidden');
    document.getElementById('next-step-container').classList.add('hidden');
    document.getElementById('btn-start-draw').disabled = false;
    document.getElementById('btn-start-draw').classList.remove('hidden');
    resetReelsToZero();
    
    showLoading(true);
    
    try {
        const res = await fetch('/api/current_prize_info');
        const data = await res.json();
        showLoading(false);

        if (data.status === 'finished') {
            document.getElementById('finished-section').classList.remove('hidden');
            return;
        }

        document.getElementById('prize-level').innerText = data.level;
        document.getElementById('prize-item').innerText = data.item;
        document.getElementById('remain-count').innerText = `剩餘: ${data.count}`;
        
        currentMode = data.mode;
        remainingCount = data.count;
        currentPrizeImg = data.image_path;

    } catch (e) {
        console.error(e);
        showLoading(false);
        alert("連線錯誤");
    }
}

// ==========================================
// 3. 抽獎邏輯 (修改版：支援超過10人分批顯示)
// ==========================================
async function handleStartDraw() {
    const btn = document.getElementById('btn-start-draw');
    
    // 記錄原本的按鈕文字與點擊事件，以便恢復
    const originalBtnText = btn.innerText;
    const originalOnClick = btn.onclick; 

    btn.disabled = true;

    try {
        const res = await fetch('/api/draw', { method: 'POST' });
        const data = await res.json();
        if (data.error) { alert(data.error); btn.disabled = false; return; }

        document.getElementById('next-step-container').classList.add('hidden');
        
        // 取得所有得獎者清單
        const allWinners = data.winners ? data.winners : [data.winner];
        
        // ★ 設定每批最大數量
        const BATCH_SIZE = 10; 
        let processedCount = 0; // 目前已處理的人數

        if (currentMode === 'batch' || currentMode === 'single') {
            
            // ★ 使用 while 迴圈來分批處理
            while (processedCount < allWinners.length) {
                
                // 1. 計算這一批要跑哪幾個人 (例如 0~10, 10~20...)
                const endIndex = Math.min(processedCount + BATCH_SIZE, allWinners.length);
                const currentBatch = allWinners.slice(processedCount, endIndex);

                // 2. 跑這一批的動畫
                for (let i = 0; i < currentBatch.length; i++) {
                    playSound('snd-spin'); 
                    await runSlotMachineEffect(currentBatch[i].empid, false);
                    
                    playSound('snd-win');
                    addWinnerCardToTop(currentBatch[i]);
                    
                    if (i < currentBatch.length - 1) await wait(600);
                }

                // 更新已處理人數
                processedCount += currentBatch.length;

                // 3. 如果還有剩下的人沒顯示，暫停並等待按鈕點擊
                if (processedCount < allWinners.length) {
                    const remain = allWinners.length - processedCount;
                    // 等待使用者點擊「繼續」
                    await waitForNextBatch(btn, `繼續抽出下一批 (剩餘 ${remain} 位)`);
                }
            }

            // 全部跑完才放煙火
            playSound('snd-firework');
            fireworks();
            
        } else if (currentMode === 'grand') {
            // ... (原本的大獎邏輯保持不變，或使用上一則回答的優化版) ...
            // 這裡貼上你原本的 grand 邏輯即可
            playSound('snd-spin');
            await runSlotMachineEffect(data.winner.empid, true);
            await wait(500);
            
            const modal = document.getElementById('grand-image-modal');
            document.getElementById('grand-img').src = currentPrizeImg || '/static/photos/default_prize.jpg';
            if(!currentPrizeImg) document.getElementById('grand-img').style.display = 'none';
            else document.getElementById('grand-img').style.display = 'block';

            document.getElementById('grand-winner-name').innerText = `${data.winner.dept} - ${data.winner.name}`;
            modal.classList.remove('hidden');
            
            playSound('snd-win');
            setTimeout(() => playSound('snd-firework'), 500);
            fireworks();
            setTimeout(fireworks, 1000);
        }

        document.getElementById('next-step-container').classList.remove('hidden');

    } catch (e) {
        console.error(e);
        alert("抽獎發生錯誤");
    } finally {
        // 恢復按鈕狀態
        btn.innerText = originalBtnText;
        btn.onclick = originalOnClick; // 確保原本的綁定沒有壞掉
        btn.disabled = false;
    }
}

// ==========================================
// 輔助函式：等待按鈕點擊
// ==========================================
function waitForNextBatch(btn, nextText) {
    return new Promise(resolve => {
        // 修改按鈕狀態
        btn.innerText = nextText;
        btn.disabled = false;
        
        // 暫時覆蓋 onclick 行為
        // 注意：這裡使用 onclick 覆蓋是為了確保不會觸發原本的 handleStartDraw
        // 使用者點擊後，這個 Promise 會 resolve，讓上面的 await 繼續往下跑
        btn.onclick = (e) => {
            // 阻止原本的 form submit 或其他行為
            e.preventDefault();
            e.stopPropagation();
            
            // 點擊後馬上鎖住按鈕
            btn.disabled = true;
            
            // 告訴主程式可以繼續了
            resolve();
        };
    });
}
// ==========================================
// 4. 切換下一個獎項
// ==========================================
async function goToNextLevel() {
    const btn = document.getElementById('btn-next-gift');
    btn.disabled = true;

    try {
        const res = await fetch('/api/move_next', { method: 'POST' });
        const data = await res.json();

        if (data.status === 'ok') {
            document.getElementById('next-step-container').classList.add('hidden');
            document.getElementById('grand-image-modal').classList.add('hidden');
            await initCheck();
        }
    } catch (e) {
        console.error(e);
        alert("網路錯誤");
    } finally {
        btn.disabled = false;
    }
}

function closeGrandModal() {
    document.getElementById('grand-image-modal').classList.add('hidden');
}

// ==========================================
// 5. 動畫與特效
// ==========================================
function runSlotMachineEffect(empid, isSlow) {
    return new Promise(resolve => {
        const targetStr = String(empid); 
        const duration = isSlow ? 4500 : 2500; // 時間稍微拉長一點配合音效
        const delayPerReel = isSlow ? 500 : 200;

        for (let i = 0; i < 6; i++) {
            const strip = document.getElementById(`reel-${i}`);
            const targetNum = parseInt(targetStr[i] || '0');
            const randomLoops = 10 + Math.floor(Math.random() * 5); 
            const targetIndex = (randomLoops * 10) + targetNum; 
            const translateY = -(targetIndex * CELL_HEIGHT);
            
            setTimeout(() => {
                strip.style.transition = `transform ${duration / 1000}s cubic-bezier(0.165, 0.84, 0.44, 1)`;
                strip.style.transform = `translateY(${translateY}px)`;
                strip.classList.add('spinning'); 
                
                // 計算每個輪子停止的時間點
                setTimeout(() => {
                    strip.classList.remove('spinning');
                    
                    // ★ 音效：每個輪子停下時發出 "卡" 的聲音
                    playSound('snd-stop');
                    
                    if (i === 5) resolve();
                }, duration);
                
            }, i * delayPerReel);
        }
    });
}

function addWinnerCardToTop(winner) {
    const grid = document.getElementById('winners-grid-area');
    const card = document.createElement('div');
    card.className = 'christmas-card';
    card.innerHTML = `
        <img src="/static/photos/${winner.empid}_400.jpg" onerror="this.src='/static/photos/default.jpg'">
        <div class="info">
            <div class="dept">${winner.dept}</div>
            <div class="name">${winner.name}</div>
            <div class="empid">${winner.empid}</div>
        </div>
    `;
    grid.appendChild(card);
    grid.scrollTop = grid.scrollHeight;
}

function resetReelsToZero() {
    for(let i=0; i<6; i++) {
        const strip = document.getElementById(`reel-${i}`);
        strip.style.transition = 'none';
        strip.style.transform = 'translateY(0px)';
    }
}

function showLoading(show) {
    const el = document.getElementById('loading-overlay');
    if(show) el.classList.remove('hidden');
    else el.classList.add('hidden');
}

function fireworks() {
    const canvas = document.getElementById('fireworks-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const particles = [];
    const colors = ['#f1c40f', '#e74c3c', '#3498db', '#2ecc71', '#9b59b6'];

    for(let i=0; i<100; i++) {
        particles.push({
            x: canvas.width / 2, y: canvas.height * 0.6,
            vx: (Math.random() - 0.5) * 15, vy: (Math.random() - 0.5) * 15,
            life: 1, color: colors[Math.floor(Math.random()*colors.length)]
        });
    }

    function animate() {
        ctx.clearRect(0,0,canvas.width, canvas.height);
        let alive = false;
        particles.forEach(p => {
            if(p.life > 0) {
                p.x += p.vx; p.y += p.vy; p.vy += 0.2; p.life -= 0.02;
                ctx.globalAlpha = p.life; ctx.fillStyle = p.color;
                ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, Math.PI*2); ctx.fill();
                alive = true;
            }
        });
        if(alive) requestAnimationFrame(animate);
        else ctx.clearRect(0,0,canvas.width, canvas.height);
    }
    animate();
}

function createSnowflakes() {
    const container = document.getElementById('snow-container');
    if(!container) return;
    for(let i=0; i<40; i++) {
        const f = document.createElement('div');
        f.className = 'snowflake'; f.innerText = '❄';
        f.style.left = Math.random()*100 + 'vw';
        f.style.animationDuration = (Math.random()*5 + 5) + 's';
        f.style.fontSize = (Math.random()*10 + 10) + 'px';
        f.style.opacity = Math.random();
        container.appendChild(f);
    }
}