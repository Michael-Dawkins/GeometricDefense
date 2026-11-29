import type { JSX } from 'preact';
import { go, mission, screen } from '../app/state';
import { Cutscene } from './Cutscene';
import { Hud } from './hud/Hud';
import { Briefing } from './screens/Briefing';
import { Campaign } from './screens/Campaign';
import { Codex } from './screens/Codex';
import { Debrief } from './screens/Debrief';
import { Choice, Credits } from './screens/Endings';
import { Lab } from './screens/Lab';
import { Settings } from './screens/Settings';
import { Title } from './screens/Title';

function Current(): JSX.Element {
  const s = screen.value;
  switch (s.name) {
    case 'title':
      return <Title />;
    case 'cutscene':
      return <Cutscene key={s.id} id={s.id} onDone={() => go(s.next)} />;
    case 'campaign':
      return <Campaign act={s.act} />;
    case 'briefing':
      return <Briefing key={s.missionId} mission={mission(s.missionId)} />;
    case 'battle':
      return <Hud mission={mission(s.missionId)} endless={s.endless} />;
    case 'debrief':
      return <Debrief result={s.result} outcome={s.outcome} survivalBest={s.survivalBest} />;
    case 'choice':
      return <Choice />;
    case 'credits':
      return <Credits />;
    case 'lab':
      return <Lab />;
    case 'codex':
      return <Codex />;
  }
}

export function Root(): JSX.Element {
  return (
    <div class={`root screen-${screen.value.name}`}>
      <Current />
      <Settings />
    </div>
  );
}
