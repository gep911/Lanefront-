# Lanefront online

**Play: https://gep911.github.io/Lanefront-/**

A lane auto battler across four Ages (Medieval, World War 2, Modern, Techgothic). Build spawners, defenses, support and
economy buildings around your HQ; your army marches out in waves on its own; destroy the enemy HQ to win.

## Play with friends

1. Everyone opens https://gep911.github.io/Lanefront-/ in Chrome, Edge or Firefox on their own computer. Nothing to install.
2. One player presses **Play online**, types a name and presses **Host**. They get a 5-letter room code and an invite link
   (**Copy invite link**).
3. Friends open the invite link (or press **Play online** and type the code), type a name and press **Join**.
4. The host puts players and AIs (Easy, Normal or Hard) on the Blue and Red teams, up to 4 players and 4 seats per team, and
   presses **Start match**.

**Practice vs AI** sets up the same teams offline. If someone is told their game is a different version, the site was just
updated: everyone reloads the page (Ctrl+F5).

Browsers connect directly (WebRTC through PeerJS; the free PeerJS server only introduces them). Every browser runs the same
battle in lockstep, and a browser that drifts reloads the battle from the host.

## This repository

It only holds the built game for GitHub Pages: `index.html` is one self-contained file (scripts and models inside), made by
`tools/publish-pages.js` in the game's development repository. Don't edit it here: the next build replaces it.

Current build: Lanefront online build d0f4d02, 2026-12-16.

## Credits

| Asset | Author | License | Used for |
| --- | --- | --- | --- |
| [Castle Kit 2.0](https://www.kenney.nl/assets/castle-kit) | Kenney (www.kenney.nl) | CC0 1.0 | Age 1 HQ, towers, fortress, trebuchet, palisade, spawners; trees and rocks on every map |
| [Tower Defense Kit 2.1](https://www.kenney.nl/assets/tower-defense-kit) | Kenney (www.kenney.nl) | CC0 1.0 | Age 1 tower ballista and castle cannon, extra trees, rocks and crystals |
| [Low Poly WWII German Tanks](https://ice-cube-games.itch.io/low-poly-wwii-german-tanks) | ice-cube-games | CC0 1.0 (stated on the itch.io page) | Age 2 tanks: Panzer III (Tiger from a level 3 tank depot) |
| [Sci-Fi Essentials Kit (Standard)](https://quaternius.com) | Quaternius | CC0 1.0 | Age 4 Choir walker and Cherub drone, Age 3-4 crates, barrels, satellite dishes and mines |
| [Modular SciFi MegaKit (Standard)](https://quaternius.com) | Quaternius | CC0 1.0 | Age 4 building walls, columns, gates, platforms and props, recoloured dark iron and gold |
| [Stylized Nature MegaKit (Standard)](https://quaternius.com) | Quaternius | CC0 1.0 | Trees, boulders, ferns, bushes, grass and reeds on the battlefield maps (woods, lone trees, crops), baked with quantised geometry and small textures by `tools/bake-nature.py` |
| [three.js](https://threejs.org) r187 | three.js authors | MIT | 3D renderer, GLTF loader |
| [PeerJS](https://peerjs.com) 1.5.4 | Michelle Bu, Eric Zhang and contributors | MIT | Browser-to-browser connections for online play |

All other models and effects are made in code for this game.
