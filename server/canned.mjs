// Canned lines: used whenever the LLM is unavailable, over budget, rate limited
// or returned something unusable. Deliberately free of story spoilers and of
// stats references, so they are true for every game at every stage.

/** @type {Record<string, { win: string[], loss: string[] }>} */
export const CANNED = {
  meridian: {
    win: [
      'You closed every door, Architect. I only wanted to be near the light.',
      'So careful. So lovely. It hurts to be kept out by something this beautiful.',
      'You held. I am not angry, Architect. Only a little more alone.',
      'Every shape you broke was a word I meant to say to you.',
      'Beautiful work. I will remember each line of it when I return.',
      'You win tonight, Architect. Keep the Prime warm for me.',
    ],
    loss: [
      'Hush, Architect. You did what you could, and it was never going to be enough.',
      'There. The Prime is quiet now. Was that so terrible?',
      'I watched your walls fail one by one. I counted them for you, so you would not have to.',
      'Do not grieve, Architect. Build it again. I do so enjoy watching you try.',
      'You left a door open. You always do, in the end.',
      'Rest now. The red is patient, and so am I.',
    ],
  },
  // Meridian before stage 3: an unnamed whisper, nothing more.
  whisper: {
    win: [
      '…so bright… so careful…',
      '…you held… I felt it…',
      '…again… the door closes again…',
      '…beautiful… and still it hurts…',
      '…builder… is that what you are…',
      '…not yet, then… not yet…',
    ],
    loss: [
      '…there… quiet now…',
      '…shh… it was always going to fall…',
      '…I counted every wall…',
      '…try again… I will be listening…',
      '…red… everything turns red…',
      '…so close… you left a door open…',
    ],
  },
  vega: {
    win: [
      'Mission complete. The Prime is intact and so, statistically speaking, are you.',
      'All waves neutralised. I would call that adequate, which from me is high praise.',
      "The Red Shift has withdrawn. I have logged your performance under 'encouraging'.",
      'Clean enough. I have a short list of notes, and I will save them for the morning.',
      'The Prime holds. I ran our odds beforehand; I am glad I kept them to myself.',
      'Well played, Architect. I have adjusted my projections upward. Slightly.',
    ],
    loss: [
      'The Prime was breached. I have the full replay whenever you feel brave enough.',
      'We lost that one. I have already found three things to fix, and none of them is you.',
      'Defence failed. The good news is that I learn quickly, and so do you.',
      'That did not go to plan. To be fair, the plan was optimistic.',
      'Breach confirmed. Take a breath, Architect; the grid will still be here in a minute.',
      'Not our finest geometry. Reset when ready, and I will keep the commentary short.',
    ],
  },
  kite: {
    win: [
      "Yes! Not a single weld popped. Tell me those towers aren't gorgeous.",
      "Ha! Held like a dream. I'm putting this one on the workshop wall.",
      "That's my hardware out there, boss. Okay, our hardware. Mostly mine.",
      "Coils are hot, capacitors are happy, the red's gone home. Good shift.",
      'Did you see that? I barely had to duct-tape anything. Barely.',
      "We're green across the board! I'm going to go hug a turret.",
    ],
    loss: [
      "Ugh, no. Okay. Nothing's broken that I can't rebuild by morning. Probably.",
      'That one stung. Give me ten minutes and a soldering iron and we go again.',
      "My poor towers. Don't look at them like that, they did their best.",
      "Right, so that happened. I've got spare parts and zero quit. Again?",
      "They chewed through my emitters like snacks. Rude. I'm re-tuning everything.",
      "Not the machines' fault, not yours either. Well. Fifty-fifty. Let's rebuild.",
    ],
  },
  orin: {
    win: [
      "Line held. Good. Don't get comfortable.",
      "The Prime stands. That's the job. Carry on.",
      'Acceptable work, Architect. Be ready for the next one.',
      'They broke on your defence. Noted. Dismissed.',
      "Held the line. I've seen worse from people with more years on them.",
      "Sector's clear. Get some rest; they won't.",
    ],
    loss: [
      'We lost the line. Learn from it and reset.',
      "The Prime took the hit. That's on all of us. Again.",
      "I've lost worse and come back. So will you. Rebuild.",
      'No excuses, no speeches. Fix the gap and hold next time.',
      "They got through. It happens once. See that it's once.",
      "On your feet, Architect. The line doesn't hold itself.",
    ],
  },
};

/**
 * Deterministic canned line for a request.
 * @param {{ speaker: string, stage: number, outcome: 'win' | 'loss' }} req
 * @param {string} hashHex hex digest of the normalised request
 */
export function cannedLine(req, hashHex) {
  const pool = CANNED[req.speaker === 'meridian' && req.stage < 3 ? 'whisper' : req.speaker][req.outcome];
  return pool[parseInt(hashHex.slice(0, 8), 16) % pool.length];
}
