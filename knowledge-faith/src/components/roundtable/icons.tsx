import {
  BookOpen,
  FileCheck,
  GitCompare,
  Link,
  Mic,
  Scale,
  ScanSearch,
  ScrollText,
  Search,
  type LucideIcon,
} from 'lucide-react';
import type { IconKey } from './types.ts';

export const ICON_MAP: Record<IconKey, LucideIcon> = {
  mic: Mic,
  book: BookOpen,
  chain: Link,
  scroll: ScrollText,
  search: Search,
  scan: ScanSearch,
  compare: GitCompare,
  scale: Scale,
  report: FileCheck,
};

export function StudioIcon({
  name,
  size = 20,
  className = 'text-amber-300',
  strokeWidth = 1.6,
}: {
  name: IconKey;
  size?: number;
  className?: string;
  strokeWidth?: number;
}) {
  const Icon = ICON_MAP[name];
  return <Icon size={size} strokeWidth={strokeWidth} className={className} aria-hidden />;
}
