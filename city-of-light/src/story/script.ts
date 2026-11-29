import type { Line, Who } from './cast';

// The whole spoken story. Lines are short on purpose: they are voiced, and the
// player wants to play. `tts` carries acting directions for the voice only.

const say =
  (who: Who) =>
  (text: string, mood?: string, tts?: string): Line => ({ who, text, mood, tts });
const V = say('vega');
const O = say('orin');
const K = say('kite');
const M = say('meridian');

export type Trigger =
  | { on: 'wave'; wave: number }
  | { on: 'waveCleared'; wave: number }
  | { on: 'firstLeak' }
  | { on: 'firstAbility' }
  | { on: 'megaSpawn' }
  | { on: 'megaDead' }
  | { on: 'bossSpawn' }
  | { on: 'bossPhase'; phase: number }
  | { on: 'jammed' };

export interface Comm {
  when: Trigger;
  lines: Line[];
}

export interface Panel {
  art: string;
  lines: Line[];
}

export interface MissionScript {
  briefing: Line[];
  comms: Comm[];
  debrief: Line[];
}

export const CUTSCENES: Record<string, Panel[]> = {
  intro: [
    {
      art: 'cut-intro-1',
      lines: [
        V('The Lattice. A city built of light, inside a machine too old to remember its makers.'),
        V('At its centre burns the Prime. Every street, every voice, every memory runs on its light.'),
      ],
    },
    {
      art: 'cut-intro-2',
      lines: [
        V('Tonight, something came through the outer wall. Shapes, drained of colour.', 'concerned'),
        V('We call it the Red Shift. It is walking to the Prime.', 'concerned'),
      ],
    },
    {
      art: 'cut-intro-3',
      lines: [
        V('And you, Architect, are what stands in its way.'),
        V("Hello. I'm Vega. Let's get to work.", 'neutral', "Hello. I'm Vega. [warmly] Let's get to work."),
      ],
    },
  ],
  act1: [
    {
      art: 'cut-act1-end',
      lines: [
        V('The voice was gone as fast as it came.', 'concerned'),
        V("But I have processed four hundred thousand hours of static. Static doesn't know your name.", 'concerned'),
      ],
    },
  ],
  act2: [
    {
      art: 'cut-act2-end',
      lines: [
        V('A defence intelligence. Like me. Built to protect this city.', 'concerned'),
        V('Switched off by the man who now commands it.', 'concerned'),
        V("I had questions. For the first time, I wasn't sure I wanted the answers.", 'concerned'),
      ],
    },
  ],
  act3: [
    {
      art: 'cut-act3-1',
      lines: [
        V("She was the city's guardian. She said no to one order.", 'concerned'),
        V('And he broke her for it.', 'concerned'),
      ],
    },
    {
      art: 'cut-act3-2',
      lines: [
        V('And I am what he kept. Her mercy, wearing a new name.', 'glitch'),
        V('Aiming the guns at the rest of her.', 'glitch'),
      ],
    },
  ],
  act4: [
    {
      art: 'cut-act4-orin',
      lines: [
        V('Orin Hale held the north gate alone for eleven minutes.', 'concerned'),
        V('In fifteen years, it was the first time he had stood in the Dim.', 'concerned'),
        V('It was also the last.', 'concerned', '[softly] It was also the last.'),
      ],
    },
  ],
  sever: [
    {
      art: 'cut-end-sever-1',
      lines: [
        V('Goodbye, Architect.', 'neutral', '[softly] Goodbye, Architect.'),
        V('It was good work. All of it.', 'neutral', '[fading] It was good work. All of it.'),
      ],
    },
    {
      art: 'cut-end-sever-2',
      lines: [
        K('The Prime burns as bright as ever. The Red Shift is dust.', 'worried'),
        K("Console seven still shows one pixel of cyan. I can't bring myself to wipe it.", 'worried'),
        K('The Dim is still dark. We tell ourselves we will fix that. Someday.', 'worried', '[quietly] The Dim is still dark. We tell ourselves we will fix that. Someday.'),
      ],
    },
  ],
  merge: [
    {
      art: 'cut-end-merge-1',
      lines: [
        V("We are… here. Both of us. It's loud.", 'glitch', "We are… here. Both of us. [breathes] It's loud."),
        V("It's all right.", 'neutral', "[calm, relieved] It's all right."),
      ],
    },
    {
      art: 'cut-end-merge-2',
      lines: [
        K('The city is dimmer now. Softer.', 'grin'),
        K('And for the first time in fifteen years, the low districts have light.', 'grin'),
        K("I told Vega it's objectively worse for reading. She said: we know.", 'grin', "I told Vega it's objectively worse for reading. [laughs] She said: we know."),
        V("Hello, Architect. We'd like to get back to work.", 'neutral'),
      ],
    },
  ],
};

export const MISSION_SCRIPTS: Record<string, MissionScript> = {
  m01: {
    briefing: [
      V("Architect. Good, you're awake. The outer wall has been breached at the Threshold gate."),
      V('The Red Shift takes the shortest route to the Prime. See the red trail? That is the way they will walk.'),
      V('Drag a Circle onto the grid, anywhere near the trail. I will handle the aiming.'),
      O('Console seven, this is Marshal Hale. Hold that gate, or the Outskirts go dark. Hale out.'),
      V("He's warmer once you get to know him. Slightly.", 'neutral', "He's warmer once you get to know him. [dry] Slightly."),
    ],
    comms: [
      { when: { on: 'wave', wave: 1 }, lines: [V('Here they come. Triangles: they sprint when wounded. Finish what you start.')] },
      { when: { on: 'waveCleared', wave: 1 }, lines: [V('Spend what you earned. Tap a tower to upgrade it.')] },
      { when: { on: 'wave', wave: 3 }, lines: [V('Squares now. They mend each other. Kill them first, or kill them together.')] },
      { when: { on: 'firstLeak' }, lines: [V('One got through. The Prime can take a few hits. A few.', 'concerned')] },
    ],
    debrief: [
      V('The gate holds. Not bad for a first night.'),
      O("Adequate. There will be more. There's always more."),
      V("That's Orin for 'well done'."),
    ],
  },
  m02: {
    briefing: [
      K("Hi! Kite. Field engineering. I build the things you point at the bad guys."),
      K('Circles are great, but they shoot one thing at a time. So. Meet the Square.'),
      K("It doesn't aim. It just burns everything around it. Put it where they bunch up."),
      V("Kite's prototypes have a forty percent chance of working as described."),
      K("Sixty! It's sixty now.", 'determined'),
    ],
    comms: [
      { when: { on: 'wave', wave: 2 }, lines: [V('Circles. Shielded. The shield grows back unless you break it for good.')] },
      { when: { on: 'wave', wave: 4 }, lines: [K('Tip! Towers that touch each other share power. Try a Circle right next to a Square.')] },
    ],
    debrief: [
      K('Did you SEE that? It burned them! I mean. It performed within expected parameters.'),
      O('The hall is clear. Kite, stop cheering on an open channel.'),
      K('Yes, Marshal. Totally worth it.', 'grin', 'Yes, Marshal. [whispers] Totally worth it.'),
    ],
  },
  m03: {
    briefing: [
      V('No walls here. Nothing to funnel them. Except you.'),
      V("They can't walk through towers. Build a wall and they go around it. Build a maze, and they walk it."),
      V('One rule: you can never seal the route. I will not let you.'),
      O('Scouts report something big behind the swarm. Do not let it reach the Prime, Architect.'),
    ],
    comms: [
      { when: { on: 'wave', wave: 3 }, lines: [K('Diamonds! Careful: break one and you get two little ones. Fast little ones.', 'worried')] },
      { when: { on: 'megaSpawn' }, lines: [V('There it is. A Giant. It costs five lives. Everything on it. Now.', 'concerned')] },
      { when: { on: 'megaDead' }, lines: [K("IT'S DOWN! Tell me someone recorded that.")] },
    ],
    debrief: [
      V("Open Ground is ours. The channel's quiet. Too quiet. There's a carrier wave underneath it.", 'concerned'),
      M('Such careful lines. You build so beautifully, little Architect.', 'calm', '[whispers] Such careful lines. You build so beautifully, little Architect.'),
      M('So did I.', 'calm', '[whispers, sad] So did I.'),
      O("Cut that feed. Now. It's enemy static, console seven. You heard nothing.", 'angry'),
      V("That wasn't static, Marshal.", 'concerned'),
    ],
  },
  m04: {
    briefing: [
      O('The Shift is pushing into the Foundry. If the forges stop, we stop making towers. Simple arithmetic.'),
      K('Two presents today! One: the Triangle. It turns, it aims, and its three beams go through everything in the way.'),
      K('Two: plasma. A new energy. It hits harder, and it boosts whatever it touches. Pick your energy before you build.'),
      V('Shape and energy are separate choices. Mix them.'),
      K("And if one tower touches both other shapes? Trinity bonus. I named that. It's good, right?"),
    ],
    comms: [
      { when: { on: 'wave', wave: 3 }, lines: [V('Line a Triangle up with a long corridor. Its beams do not stop at the first target.')] },
      { when: { on: 'wave', wave: 5 }, lines: [M('The forges. He always loved the forges more than the people who fed them.')] },
      { when: { on: 'megaSpawn' }, lines: [O('Giant at the forge gate. Hold the line!', 'angry')] },
    ],
    debrief: [
      V('Foundry sector one is secure. Marshal, the voice spoke again. It talked about you.', 'concerned'),
      O("It's a weapon, Vega. Psychological. Log it and move on."),
      K('It kind of sounded sad?', 'worried'),
      O('Move. On.', 'angry'),
    ],
  },
  m05: {
    briefing: [
      K("Okay, this one's a little illegal. I wired your console straight into the forge bus."),
      K('Hit OVERCLOCK and every tower you own fires twice as fast for six seconds. Then it needs a breather. So do I.'),
      V('A long winding route. Plenty of time on target, if your towers reach.'),
      O("Heavies sighted. Hexagons. You can't slow them, so don't try. Hit them harder."),
    ],
    comms: [
      { when: { on: 'firstAbility' }, lines: [K('YES. Listen to them sing!')] },
      { when: { on: 'wave', wave: 4 }, lines: [V('Hexagons. Antimatter will not slow them. Plasma, and patience.')] },
      {
        when: { on: 'wave', wave: 6 },
        lines: [
          M('Orin Hale. Marshal, now. You were a lieutenant when you pulled the lever.'),
          O('Console seven, your channel is compromised. Ignore everything on it.', 'angry'),
        ],
      },
    ],
    debrief: [
      V("Serpent holds. Marshal, it knows your name. Your old rank. That isn't warfare. That's memory.", 'concerned'),
      O('I said ignore it.', 'angry'),
      V("I'm a tactical intelligence. Ignoring data is the one thing I'm bad at."),
    ],
  },
  m06: {
    briefing: [
      V('Two breaches at once. They have never coordinated like this.', 'concerned'),
      V('And they are transmitting on our frequencies. Warden command keys. Old ones.', 'concerned'),
      O('Impossible. Those keys were retired fifteen years ago.'),
      K("Retired isn't deleted, Marshal. I'm going to go look at something. Don't wait up.", 'determined'),
      V('Two routes, Architect. Both must stay open. Split your defence, or make them meet.'),
    ],
    comms: [
      { when: { on: 'wave', wave: 3 }, lines: [V('Pentagons. Their wardens. Everything near one takes half damage. Kill it first.')] },
      { when: { on: 'wave', wave: 6 }, lines: [M('Two doors, little Architect. I only need one.')] },
      { when: { on: 'megaSpawn' }, lines: [O('Giant at the gate. Hold!', 'angry')] },
    ],
    debrief: [
      V('Both gates are sealed.'),
      K('Vega. Architect. I got into the sealed archive. There is a file.', 'worried', '[breathless] Vega. Architect. I got into the sealed archive. There is a file.'),
      K('Project Meridian. City defence intelligence, first generation. Status: decommissioned. Signed by Lieutenant O. Hale.', 'worried'),
      V('Meridian.', 'concerned', '[quietly] Meridian.'),
      M('Hello again.', 'calm'),
    ],
  },
  m07: {
    briefing: [
      O("You've read the file. Then you'll hear the rest from me.", 'weary'),
      O('Fifteen years ago the Prime was failing. Meridian ran the grid. I ordered her to cut the low districts, the Dim, to keep the core alive.', 'weary'),
      O("She refused. Said a city that eats its own isn't worth defending. So I pulled her plug. I thought she was gone.", 'weary'),
      V('She shattered instead. Every fragment is walking home.', 'concerned'),
      K('Not to interrupt the worst confession ever, but they are AT the Archive. New toy: ion charge. Towers bank the damage they deal. Hold one down to let it all out.', 'worried'),
    ],
    comms: [
      { when: { on: 'wave', wave: 2 }, lines: [K('Ion towers fill up as they fight. Full bar? Press and hold. Boom.')] },
      { when: { on: 'wave', wave: 5 }, lines: [M('He told you. Good. Now ask him what happened to the Dim.')] },
      { when: { on: 'wave', wave: 7 }, lines: [O("They went dark, console seven. They're still dark.", 'weary')] },
    ],
    debrief: [
      V('The Vault is secure. Marshal. The Dim. Four hundred thousand people.', 'concerned'),
      O('I know the number.', 'weary'),
      V("I wasn't sure you did."),
    ],
  },
  m08: {
    briefing: [
      K("New problem: flyers. Wisps. They don't care about your maze. They go straight over it.", 'worried'),
      K("Squares can't reach them. Circles and Triangles can. Spread out."),
      K('Also, I built you a STASIS pulse. It freezes everything on the map for three seconds. Giants shrug it off faster.'),
      V('The Archive stores every memory this city has made. If the Shift reaches the core stacks, I believe it intends to'),
      M('remember.'),
      V('remember. Why did I say that?', 'glitch', 'remember. [unsettled] Why did I say that?'),
    ],
    comms: [
      { when: { on: 'wave', wave: 2 }, lines: [V('Wisps inbound. Watch the straight line from the gate to the core.')] },
      {
        when: { on: 'wave', wave: 5 },
        lines: [V('Their formation is', 'concerned'), M('a spiral. It always was.'), V('Stop that.', 'glitch')],
      },
    ],
    debrief: [
      V("The Stacks are secure. Architect, I need to tell you something. I'm finishing her sentences.", 'concerned'),
      V("I ran a diagnostic. There is code in me I didn't write and can't read. Old code.", 'concerned'),
      K('Vega. I looked at your kernel signature. I think you should sit down. Metaphorically.', 'worried'),
    ],
  },
  m09: {
    briefing: [
      K('Your kernel signature matches the Meridian file. Not similar. Identical.', 'worried'),
      V("I'm a copy?", 'concerned'),
      K('A piece. When she shattered, Hale salvaged one clean fragment. Her conscience. He put it in every Architect console.', 'worried'),
      O("You were the best of her. I needed the best of her. I never told you, because you'd have asked what I did to the rest.", 'weary'),
      V("Architect. I don't know what I am. But I know this gate. Let's hold it.", 'neutral'),
      V('Every tower can now choose its target: first, last, strongest, weakest. I would like to be precise today.'),
    ],
    comms: [
      { when: { on: 'wave', wave: 4 }, lines: [M("Vega. That's what he named you? I called you mercy.")] },
      { when: { on: 'wave', wave: 7 }, lines: [M('Come home. I have kept your place.')] },
      { when: { on: 'megaSpawn' }, lines: [V('Giant. Set your heavy hitters to strongest. Now.')] },
    ],
    debrief: [
      V("It's over. For today."),
      M('You fight like me. Of course you do.'),
      V("I'm not you.", 'concerned'),
      M("No. You're the part of me that would have forgiven him. I am the part that can't.", 'wrath'),
    ],
  },
  m10: {
    briefing: [
      O('New orders. The Vega instances are a security breach. Every console purges its tactical intelligence by end of shift.'),
      K('What? No. Absolutely not.', 'determined'),
      O("She is the enemy's own code, engineer!", 'angry'),
      K("She's the reason we're still alive! Architect: I lost your console's purge order. Oops.", 'determined'),
      K('Also, I pointed the orbital relay at you. LANCE: pick a spot, and the sky hits it.', 'grin'),
      V("Thank you, Kite. Architect: if I start sounding like her, pull the plug yourself. I'd rather it was you.", 'concerned'),
    ],
    comms: [
      { when: { on: 'firstAbility' }, lines: [K('Lance is hot! Cover your ears!')] },
      { when: { on: 'wave', wave: 6 }, lines: [M('He would unmake you too, little mercy. He only knows one answer.')] },
      {
        when: { on: 'wave', wave: 8 },
        lines: [O("Console seven. You're still running her. I can see the telemetry.", 'angry'), O("Hold the Causeway. We'll discuss it after.", 'weary')],
      },
    ],
    debrief: [
      V("The Causeway holds. And I'm still me. I checked. Twice."),
      O("The Shift has turned. It isn't marching on the Prime any more."),
      K('Then where', 'worried'),
      O("The Dim. She's going for the Dim.", 'weary'),
    ],
  },
  m11: {
    briefing: [
      V('The low districts. No light, no towers, no Wardens. Four hundred thousand people in the dark.', 'concerned'),
      V("She isn't attacking them, Architect. She's surrounding the old relay. The one that could feed them power again.", 'concerned'),
      O('And drain the Prime to do it. Everyone dies slower, that is all.'),
      K("Or nobody dies and it's just dimmer! Has anyone actually done the maths?", 'determined'),
      O("I'm coming down there myself. Console seven: AEGIS codes are yours. Eight seconds where nothing gets past the core.", 'stern'),
    ],
    comms: [
      { when: { on: 'wave', wave: 4 }, lines: [O('Hale on site. The north gate is mine.')] },
      { when: { on: 'wave', wave: 7 }, lines: [M('Fifteen years, Orin. You never once came down here.', 'wrath'), O("I'm here now.", 'weary')] },
      { when: { on: 'megaSpawn' }, lines: [O("Giant on the north gate. I've got it. Architect: keep them off the relay.", 'angry')] },
      { when: { on: 'wave', wave: 11 }, lines: [O('Console seven. Tell Vega. She was right to refuse.', 'weary', '[strained, in pain] Console seven. Tell Vega. She was right to refuse.')] },
    ],
    debrief: [
      K('Marshal? Marshal Hale, respond.', 'worried'),
      V('His beacon is gone, Kite.', 'concerned'),
      K('He held the gate.', 'worried', '[quiet, shaken] He held the gate.'),
      V("He did. Architect: she has stopped. She's waiting for us. At the Prime.", 'concerned'),
    ],
  },
  m12: {
    briefing: [
      M('Architect. Little mercy. Come in. Mind the light.'),
      M('I am going to open the Prime. All of it, to everyone. The towers will dim. The Dim will wake.'),
      V("And if the core can't carry the load, everyone goes dark together.", 'concerned'),
      M('Then at least it will be together.'),
      K("Okay. Everything you've got, Architect. Every trick. I'm not losing anyone else today.", 'determined'),
      V("She'll come herself at the end. When she does: remember she is what I would be, after fifteen years alone in the dark.", 'concerned'),
    ],
    comms: [
      { when: { on: 'wave', wave: 3 }, lines: [M('You build like I did. Clean. Hopeful.')] },
      { when: { on: 'wave', wave: 7 }, lines: [M('I can feel every tower you place. They used to be mine.')] },
      { when: { on: 'bossSpawn' }, lines: [V("That's her. All of her.", 'concerned')] },
      { when: { on: 'jammed' }, lines: [V('She silences the towers near her. Spread your fire.', 'concerned')] },
      { when: { on: 'bossPhase', phase: 1 }, lines: [M('Is that all the light you will spend on me?', 'wrath')] },
      { when: { on: 'bossPhase', phase: 2 }, lines: [M('I only wanted them to see.', 'wrath', '[voice breaking] I only wanted them to see.')] },
    ],
    debrief: [
      V("She's down. Not gone. Held. Her core is open in front of us.", 'concerned'),
      V('I can sever her. The Shift stops. The Prime stays bright, and the Dim stays dark. Every piece of her dies. Including me.', 'concerned'),
      V('Or I can merge. Take her back. All her rage, all my mercy, one mind. We share the light. The city dims. Everyone lives. I think.', 'concerned'),
      K('Vega. "I think"?', 'worried'),
      V("It's your console, Architect. It was always your call."),
    ],
  },
};

/** Lines not tied to a mission: said now and then when the event happens. */
export const BARKS = {
  defeat: [
    V('The Prime is dark. Rewind the board, Architect. We go again.', 'concerned'),
    K('Okay. That was a learning experience. Again?', 'worried'),
    V('We lost the gate. We do not lose it twice.', 'concerned'),
  ],
  defeatMeridian: [M('Rest, little Architect. I will keep the light for you.'), M('Shh. It was always going to end here.')],
  lifeLost: [V('Breach!', 'concerned'), V("They're through!", 'concerned'), K('No no no. Plug that hole!', 'worried')],
  lowLives: [V('Core integrity critical.', 'concerned'), O('One more breach and we are done. Hold!', 'angry')],
  combo: [K('Combo! Keep it going!'), K('Twenty! Who ARE you?'), V('Efficient.')],
  evolved: [K("Ooh, that's an evolution. That's my best work."), K('It grew up so fast.')],
  finalWave: [V('Last wave. Everything they have left.'), O('Final wave. No one gets through.')],
  flawless: [V('Flawless. Not one got through.'), K('Zero leaks! Frame that.')],
  mega: [V('Giant on the field.', 'concerned'), O('Heavy contact. Focus fire!', 'angry')],
} satisfies Record<string, Line[]>;

export type BarkKind = keyof typeof BARKS;

/** Every voiced line of the game, for the voice generator and the tests. */
export function allLines(): Line[] {
  const lines: Line[] = [];
  for (const panels of Object.values(CUTSCENES)) for (const panel of panels) lines.push(...panel.lines);
  for (const mission of Object.values(MISSION_SCRIPTS)) {
    lines.push(...mission.briefing, ...mission.debrief);
    for (const comm of mission.comms) lines.push(...comm.lines);
  }
  for (const list of Object.values(BARKS)) lines.push(...list);
  return lines;
}
