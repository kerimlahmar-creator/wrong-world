# Wrong World

Type one line of your physics homework and watch a world that obeys it, next to the real one.

Say you mix up sin and cos on a ramp problem. Most tools give you a red X or the full solution. Here, your ramp goes flat and your block takes off by itself, while the real one stays put. You can see that something is wrong, and where to look.

Your own page can be on the screen too: prop up your phone, scan a code, and its camera shows your homework live.

## Run it

You need [Node](https://nodejs.org) 22 or newer.

```bash
npm install
npm start
```

Then open http://localhost:5173.

**To show your homework,** click **Connect your phone** and scan the code. Both devices have to be on the same Wi-Fi. Your phone will warn you that the page isn't private: it comes from your own computer, which makes its own certificate. School Wi-Fi often stops devices from reaching each other. If that happens, turn on your phone's hotspot and connect the computer to it.

## How it works

1. **Reading the line** (`src/physics/parse.ts`). `a = gsinθ - μgcosθ` becomes a tree that the computer can work out. It knows that `mg` means m times g, and that `sin30` means 30 degrees.
2. **Checking it** (`src/physics/line.ts`). The line and the textbook formula are worked out on 40 random ramps. If they agree on all of them, they're the same formula, however it's written. Numbers are turned back into letters first, so `9.8 cos 30` becomes `g cos θ`.
3. **Finding the mistake** (`src/physics/slips.ts`). A wrong line is compared with every mix of the classic slips, such as swapped sin and cos, forgotten friction, or a force where an acceleration should be.
4. **Picking the ramp** (`src/physics/scene.ts`). Many mistakes only look a little too fast on the homework's 30° ramp. So the code tries 36 ramps and picks the one where the mistake looks most impossible: flat ground, straight up, very rough.
5. **Playing it** (`src/draw/`). Both blocks start together and follow distance = ½at², each with its own a.
6. **Showing the page** (`server/phone-link.ts`, `src/link/`). The phone sends about eight photos a second to the computer over the Wi-Fi. Only the newest one is kept, in memory. Nothing is saved, and nothing goes to the internet.

The reason and the right answer stay locked until you try one fix.

## What it can't do yet

- It has one problem: a block on a ramp with friction.
- You type the line yourself. It shows your page but doesn't read it.
- It uses one friction number for both sticking and sliding.
- A number with no formula only works on the homework's own ramp.
- It hasn't been tested with students yet.

## Tests

```bash
npm test
npm run test:page
```

The first checks the physics, the line reader and the phone link. The second uses the page in Chrome, with a pretend phone and camera.

## Credits

**The idea of acting out a wrong answer isn't new.** Researchers in Japan call it error-based simulation. See Hirashima, Imai, Horiguchi and Toumoto, [Error-Based Simulation to Promote Awareness of Errors in Elementary Mechanics and Its Evaluation](https://doi.org/10.3233/978-1-60750-028-5-409) (2009), and Ueno, Tomoto, Horiguchi and Hirashima, [A Support System for Learning Physics in Which Students Identify Errors Using Measurements Displayed by a Measurement Tool](https://library.apsce.net/index.php/ICCE/article/download/533/488/958) (2019).

**Projects that do something close:** [Sketch Lab](https://github.com/aayushs-edu/sketch-lab) turns a drawing of a physics problem into a simulation. [Pen-Up](https://github.com/divya2008-star/pen-up) and [Over the Shoulder](https://github.com/007Aurick/Over-the-Shoulder) watch you work on paper and point out your first wrong step.

**AI:** Claude Code wrote the code, the tests and this file. The app itself has no AI in it.

**Packages:** [Vite](https://vite.dev) with its basic SSL plugin, [uqr](https://github.com/unjs/uqr) for the code to scan, and three open fonts: Mynerve, STIX Two Text and Commissioner.
