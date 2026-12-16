import { Award, BookOpen, FlaskConical, Layers, Scale, ScrollText, Waypoints } from 'lucide-react';
import type { SpecialistAgentFinding } from '../../shared/sevenAgentTypes.ts';

export function agentVisualSpec(agentId: SpecialistAgentFinding['agentId']) {
  switch (agentId) {
    case 'quran_tafsir':
      return {
        Icon: BookOpen,
        accentHex: '#B45309',
        badgeBg: '#FEF3C7',
        badgeText: '#78350F',
        badgeBorder: '#F59E0B',
        iconBg: '#78350F',
        iconText: '#FDE68A',
      };
    case 'hadith_sunnah':
      return {
        Icon: ScrollText,
        accentHex: '#0F5132',
        badgeBg: '#D1FAE5',
        badgeText: '#064E3B',
        badgeBorder: '#10B981',
        iconBg: '#073C30',
        iconText: '#F9E7B9',
      };
    case 'isnad_rijal':
      return {
        Icon: Waypoints,
        accentHex: '#1E3A8A',
        badgeBg: '#DBEAFE',
        badgeText: '#1E3A8A',
        badgeBorder: '#60A5FA',
        iconBg: '#1E3A8A',
        iconText: '#EFF6FF',
      };
    case 'fiqh_consensus':
      return {
        Icon: Scale,
        accentHex: '#92400E',
        badgeBg: '#FFEDD5',
        badgeText: '#7C2D12',
        badgeBorder: '#F97316',
        iconBg: '#7C2D12',
        iconText: '#FFEDD5',
      };
    case 'linguistic_maqasid':
      return {
        Icon: Layers,
        accentHex: '#775380',
        badgeBg: '#F1E9F3',
        badgeText: '#5D3D66',
        badgeBorder: '#CEB6D3',
        iconBg: '#62426B',
        iconText: '#F5EAF7',
      };
    case 'modern_science':
      return {
        Icon: FlaskConical,
        accentHex: '#28647A',
        badgeBg: '#E2F1F6',
        badgeText: '#214C61',
        badgeBorder: '#AFCDDB',
        iconBg: '#255970',
        iconText: '#E4F3FA',
      };
    case 'executive_synthesis':
      return {
        Icon: Award,
        accentHex: '#073C30',
        badgeBg: '#FEF3C7',
        badgeText: '#78350F',
        badgeBorder: '#D4AF37',
        iconBg: '#073C30',
        iconText: '#D4AF37',
      };
  }
}
