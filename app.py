from flask import Flask, render_template, jsonify, request
import pandas as pd
import random
import os
from datetime import datetime

app = Flask(__name__)

# --- 全域變數 ---
participants = []
# prizes_queue 不需要全域常駐了，改為動態讀取
current_prize_index = 0       # 目前進行到 Excel 的第幾列 (從 0 開始)
current_prize_drawn_count = 0 # 目前這個獎項「已經」抽出了幾個 (用來計算剩餘數量)
winners_record = set()
RESULT_FILE = 'winners_result.xlsx'
PRIZE_FILE = 'prizes.xlsx'
PARTICIPANT_FILE = 'participants.xlsx'

def load_participants():
    """只在啟動時讀取一次人員名單 (假設人員不會中途變動)"""
    global participants, winners_record
    
    if os.path.exists(PARTICIPANT_FILE):
        df_p = pd.read_excel(PARTICIPANT_FILE, dtype={'empid': str})
        participants = df_p.to_dict('records')
    else:
        print(f"錯誤: 找不到 {PARTICIPANT_FILE}")
        participants = []

    # 初始化結果檔與中獎紀錄
    if not os.path.exists(RESULT_FILE):
        df_res = pd.DataFrame(columns=['timestamp', 'level', 'prize', 'empid', 'name', 'dept'])
        df_res.to_excel(RESULT_FILE, index=False)
    else:
        # 重啟時讀取已中獎名單
        try:
            df_existing = pd.read_excel(RESULT_FILE, dtype={'empid': str})
            winners_record = set(df_existing['empid'].tolist())
        except:
            winners_record = set()

def load_prizes_dynamic():
    """★ 熱加載關鍵：每次呼叫都重新讀取 Excel"""
    if not os.path.exists(PRIZE_FILE):
        return []
    try:
        # 讀取 Excel，並將空值填補為空字串 (避免 NaN 錯誤)
        df_z = pd.read_excel(PRIZE_FILE).fillna('')
        return df_z.to_dict('records')
    except Exception as e:
        print(f"讀取獎項 Excel 失敗: {e}")
        return []

def save_winner_to_excel(winner_data, prize_info):
    try:
        df_current = pd.read_excel(RESULT_FILE, dtype={'empid': str})
    except:
        df_current = pd.DataFrame()
    
    new_rows = []
    data_list = winner_data if isinstance(winner_data, list) else [winner_data]
    
    for w in data_list:
        new_rows.append({
            'timestamp': datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            'level': prize_info['level'],
            'prize': prize_info['item'],
            'empid': w['empid'],
            'name': w['name'],
            'dept': w['dept']
        })
    
    df_new = pd.DataFrame(new_rows)
    # 使用 concat 替代 append (新版 pandas)
    df_final = pd.concat([df_current, df_new], ignore_index=True)
    df_final.to_excel(RESULT_FILE, index=False)
    print(f"已存檔: {len(new_rows)} 筆資料")

# 啟動時載入人員
load_participants()

@app.route('/')
def index():
    return render_template('index.html')

# --- API: 切換到下一個獎項 (前端按禮物盒時呼叫) ---
@app.route('/api/move_next', methods=['POST'])
def move_next():
    global current_prize_index, current_prize_drawn_count
    
    # 索引 +1
    current_prize_index += 1
    # 重置「已抽數量」，因為換新獎項了
    current_prize_drawn_count = 0
    
    return jsonify({'status': 'ok', 'new_index': current_prize_index})

# --- API: 取得目前獎項資訊 (支援熱加載) ---
@app.route('/api/current_prize_info')
def get_current_prize():
    # 1. 重新讀取 Excel
    prizes_queue = load_prizes_dynamic()
    
    # 2. 檢查索引是否超出範圍
    if current_prize_index >= len(prizes_queue):
        return jsonify({'status': 'finished'})
    
    prize = prizes_queue[current_prize_index]
    
    # 3. 計算即時剩餘數量 (Excel 設定總數 - 目前已抽數)
    total_count = int(prize['count'])
    remaining = total_count - current_prize_drawn_count
    
    # 如果 Excel 修改導致總數變小，保護一下不顯示負數
    if remaining < 0: remaining = 0

    return jsonify({
        'status': 'ongoing',
        'level': prize['level'],
        'item': prize['item'],
        'count': remaining,  # 回傳計算後的剩餘數量
        'mode': prize['mode'],
        'image_path': prize.get('image_path', '')
    })

# --- API: 執行抽獎 ---
@app.route('/api/draw', methods=['POST'])
def draw():
    global current_prize_index, current_prize_drawn_count, winners_record
    
    # 1. 重新讀取 Excel 以確保抽的是最新的獎項設定
    prizes_queue = load_prizes_dynamic()
    
    if current_prize_index >= len(prizes_queue):
        return jsonify({'error': '抽獎已結束'})

    prize = prizes_queue[current_prize_index]
    
    # 計算還需要抽幾個
    total_count_in_excel = int(prize['count'])
    
    # 判斷模式決定這次要抽幾個
    if prize['mode'] == 'batch':
        # 批次模式：一次抽完剩下所有名額
        count_needed = total_count_in_excel - current_prize_drawn_count
    else:
        # Single 或 Grand 模式：一次只抽 1 個
        count_needed = 1

    # 如果已經抽滿了
    if current_prize_drawn_count >= total_count_in_excel:
        # 如果是前端誤按，自動跳下一關? 或者回傳錯誤
        # 這裡回傳錯誤讓前端決定是否要呼叫 move_next
        return jsonify({'error': '此獎項已全數抽出，請進入下一關'})

    # 2. 篩選未中獎者
    pool = [p for p in participants if p['empid'] not in winners_record]
    
    if len(pool) < count_needed:
        return jsonify({'error': f'人數不足 (剩餘 {len(pool)} 人，需要 {count_needed} 人)'})

    # 3. 執行抽獎
    winners = random.sample(pool, count_needed)
    
    # 4. 更新紀錄
    for w in winners:
        winners_record.add(w['empid'])
    
    save_winner_to_excel(winners, prize)
    
    # 更新「這個獎項已抽出的數量」
    current_prize_drawn_count += len(winners)
    remaining = total_count_in_excel - current_prize_drawn_count

    # 5. 回傳結果
    if prize['mode'] == 'batch':
        # 批次模式：後端不需要自動切 index，讓前端顯示完動畫後，按禮物盒呼叫 move_next
        return jsonify({
            'mode': 'batch', 
            'winners': winners,
            'remaining': remaining
        })
    
    else:
        # Single / Grand
        return jsonify({
            'mode': prize['mode'],
            'winner': winners[0],
            'remaining': remaining
        })

if __name__ == '__main__':
    app.run(debug=True, port=5000)