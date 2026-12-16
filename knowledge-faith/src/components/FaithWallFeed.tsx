import { WallFeed } from './wall/WallFeed.tsx';

export function FaithWallFeed(props: { compact?: boolean; readingPreview?: boolean }) {
  return <WallFeed {...props} />;
}

export default FaithWallFeed;
