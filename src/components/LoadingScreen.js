import { Shell } from '../AppComponents';
import { RoadLoader } from './RoadLoader';

/** A whole page showing the walking loader, for screens whose data has not arrived yet. */
export function LoadingScreen({ onBack, label }) {
  return (
    <Shell back={onBack}>
      <RoadLoader label={label} style={{ marginTop: 140 }} />
    </Shell>
  );
}
