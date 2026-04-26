# CHRONO BLOCKS 🕹️
> A Tetris-Inspired Browser Game with Time Warp & Energy System

---

## 🎮 Unique Gameplay Mechanics

### ⏪ Time Warp System
Press **Z** (or the ⏪ button on mobile) to rewind your last move. You start with **3 charges**, and each charge recharges automatically over 18 seconds. This is a genuine game-changer — made a fatal mistake? Warp back. Need to reconsider a placement? Warp. Used strategically, it separates the good runs from the great ones.

### ⚡ Energy / NUKE System
Every line you clear generates **energy**. Fill the meter to 100% and the **NUKE power-up** becomes available. Activate it with **X** (or the ⚡ button on mobile) to **vaporize the bottom 4 rows** of the board — a lifesaver when the stack gets deadly.

---

## 🚀 Run Locally

No build step needed. Just open `index.html` in any modern browser:

```bash
# Option 1: Direct open
open index.html

# Option 2: Local server (recommended for best experience)
npx serve .
# or
python3 -m http.server 8080
# then visit http://localhost:8080
```

---

## ☁️ Deploy to Netlify

### Method A: Drag & Drop (Fastest)
1. Go to [app.netlify.com](https://app.netlify.com)
2. Drag the entire `tetris/` folder onto the deploy zone
3. Done — your game is live in seconds

### Method B: Git + Netlify CI
```bash
git init
git add .
git commit -m "Initial commit — CHRONO BLOCKS"
git remote add origin https://github.com/YOUR_USERNAME/chrono-blocks.git
git push -u origin main
```
Then in Netlify:
- New site → Import from Git
- Select your repo
- Build command: *(leave blank)*
- Publish directory: `.`
- Deploy site ✅

---

## 🕹️ Controls

| Action        | Keyboard        | Mobile        |
|---------------|-----------------|---------------|
| Move          | ← →             | ← → buttons   |
| Rotate        | ↑ or tap canvas | ROTATE button |
| Soft Drop     | ↓               | ↓ button      |
| Hard Drop     | Space           | HARD DROP     |
| Hold Piece    | C               | HOLD button   |
| **Time Warp** | **Z**           | **⏪ button** |
| **NUKE**      | **X**           | **⚡ button** |
| Pause         | P / Esc         | ⏸ button     |
| Mute          | M               | 🔊 button     |

---

## 📁 File Structure

```
chrono-blocks/
├── index.html      — Game structure & screens
├── style.css       — Retro-futuristic dark theme
├── script.js       — All game logic (modular, well-commented)
├── netlify.toml    — Deployment config
└── README.md       — This file
```

---

## 🏆 Scoring

| Event          | Points                           |
|----------------|----------------------------------|
| Single line    | 100 × level                      |
| Double         | 300 × level                      |
| Triple         | 500 × level                      |
| Tetris         | 800 × level                      |
| Combo bonus    | +50 × (combo-1) × level per line |
| Hard drop      | +2 per row dropped               |
| NUKE           | +400 × level                     |
| Difficulty     | Easy 0.7× / Normal 1× / Hard 1.5× |

High score is saved to **localStorage** automatically.

---

## 🛠️ Tech Stack
- Vanilla HTML + CSS + JavaScript (zero dependencies)
- Web Audio API (synthesized sounds — no audio files)
- Canvas 2D API (game rendering + particles)
- requestAnimationFrame game loop
- localStorage for high scores
