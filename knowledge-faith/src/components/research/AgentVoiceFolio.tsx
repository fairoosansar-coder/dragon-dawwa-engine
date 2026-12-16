import { useId, useRef, useState, type CSSProperties } from 'react';
import { ChevronDown, Headphones, LoaderCircle, Pause, Play } from 'lucide-react';
import { agentByAgentId } from '../../shared/agentRegistry.ts';
import { agentReportBody, formatAgentEvidenceLabel, type SpecialistAgentFinding } from '../../shared/sevenAgentTypes.ts';
import type { Lang } from '../../shared/sources.ts';
import { StudioAcousticVisualizer } from '../roundtable/StudioAcousticVisualizer.tsx';
import { splitArabicSpans } from '../roundtable/scriptDisplay.ts';
import { agentVisualSpec } from './agentVisualSpec.ts';
import './agent-voice-folio.css';

export type AgentVoiceState = 'idle' | 'loading' | 'playing' | 'paused' | 'failed';

const COPY = {
  en: { choose: 'Choose an explanation', listen: 'Listen to report', pause: 'Pause', resume: 'Resume', loading: 'Loading audio', retry: 'Retry audio', reading: 'Now reading', more: 'Continue reading', points: 'Key findings', sources: 'References', master: 'Full Bayan · Card A', empty: 'No individual reports are available for this research.' },
  ta: { choose: 'ஒரு விளக்கத்தைத் தேர்ந்தெடுக்கவும்', listen: 'அறிக்கையைக் கேள்', pause: 'இடைநிறுத்து', resume: 'தொடரவும்', loading: 'ஒலி தயாராகிறது', retry: 'மீண்டும் முயலவும்', reading: 'இப்போது வாசிக்கப்படுகிறது', more: 'தொடர்ந்து படிக்க', points: 'முக்கியக் கண்டறிதல்கள்', sources: 'ஆதாரங்கள்', master: 'முழு பயான் · கார்டு A', empty: 'இந்த ஆய்வுக்கான தனிப்பட்ட அறிக்கைகள் எதுவும் இல்லை.' },
  si: { choose: 'විවරණයක් තෝරන්න', listen: 'වාර්තාවට සවන් දෙන්න', pause: 'විරාමය', resume: 'යළි අරඹන්න', loading: 'හඬ පූරණය වෙමින් පවතී', retry: 'යළි උත්සාහ කරන්න', reading: 'දැන් කියවන්නේ', more: 'දිගටම කියවන්න', points: 'ප්‍රධාන සොයාගැනීම්', sources: 'මූලාශ්‍ර', master: 'සම්පූර්ණ බයාන් · කාඩ් A', empty: 'මෙම පර්යේෂණය සඳහා තනි වාර්තා ලබා ගත නොහැක.' },
};

function themeStyle(agent: SpecialistAgentFinding) {
  const spec = agentVisualSpec(agent.agentId);
  return { '--folio-accent': spec.accentHex, '--folio-dark': spec.iconBg,
    '--folio-pale': spec.badgeBg, '--folio-light': spec.iconText } as CSSProperties;
}

export function AgentScriptText({ text }: { text: string }) {
  const parts = splitArabicSpans(text);
  if (!parts.some(part => part.arabic)) return <>{text}</>;
  return <>{parts.map((part, i) => part.arabic
    ? <bdi key={i} dir="rtl" lang="ar" className="agent-folio-arabic"> {part.text} </bdi>
    : <span key={i}> {part.text} </span>)}</>;
}

function AudioGlyph({ state }: { state: AgentVoiceState }) {
  if (state === 'loading') return <LoaderCircle aria-hidden className="folio-loader" />;
  return state === 'playing' ? <Pause aria-hidden /> : <Play aria-hidden />;
}

/** Keep the full text intact while giving very long reports a short first page. */
function reportPages(text: string) {
  const paragraphs = text.split(/\n+/).map(part => part.trim()).filter(Boolean);
  const first = paragraphs.shift() ?? '';
  if (first.length <= 560) return { lead: first, rest: paragraphs };
  const end = first.indexOf(' ', 420);
  if (end < 0) return { lead: first, rest: paragraphs };
  return { lead: first.slice(0, end), rest: [first.slice(end + 1), ...paragraphs] };
}

export function AgentVoiceFolio({ agents, lang, uiLang, voiceState, onListen, onFullBayan, currentLine, voiceError }: {
  agents: SpecialistAgentFinding[];
  lang: Lang;
  uiLang: Lang;
  voiceState: (agent: SpecialistAgentFinding) => AgentVoiceState;
  onListen: (agent: SpecialistAgentFinding) => void;
  onFullBayan: () => void;
  currentLine: string | null;
  voiceError: string | null;
}) {
  const [number, selectNumber] = useState<number | null>(null);
  const rail = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const copy = COPY[uiLang];
  const agent = agents.find(item => item.agentNumber === number) ?? agents[0];
  if (!agent) return <p className="agent-folio-empty">{copy.empty}</p>;

  function select(item: SpecialistAgentFinding) {
    selectNumber(item.agentNumber);
    const index = rail.current;
    const button = index?.querySelector<HTMLElement>(`[data-seat="${item.agentNumber}"]`);
    if (!index || !button || index.scrollWidth <= index.clientWidth) return;
    const left = button.getBoundingClientRect().left - index.getBoundingClientRect().left;
    if (left < 0 || left + button.offsetWidth > index.clientWidth) {
      index.scrollLeft += left - (index.clientWidth - button.offsetWidth) / 2;
    }
  }

  const state = voiceState(agent);
  const { Icon, accentHex } = agentVisualSpec(agent.agentId);
  const entry = agentByAgentId(agent.agentId);
  const { lead, rest } = reportPages(agentReportBody(agent));
  const audioLabel = (value: AgentVoiceState) => value === 'playing' ? copy.pause : value === 'paused' ? copy.resume : value === 'loading' ? copy.loading : value === 'failed' ? copy.retry : copy.listen;
  const arabicOnlyQuote = Boolean(agent.arabicQuote?.trim()) && splitArabicSpans(agent.arabicQuote ?? '').every(part => part.arabic);
  const headline = agent.executiveHeadline?.trim();
  const hasPoints = agent.keyPoints?.some(point => point.trim());
  const citations = [...new Set(agent.citations?.filter(cite => cite.trim()))];

  return (
    <section className="agent-folio" data-testid="agent-voice-folio" aria-label={copy.choose}>
      <div className="agent-folio-layout">
      <div className="agent-folio-index" role="group" aria-label={copy.choose} ref={rail}>
        {agents.map((item, idx) => {
          const itemState = voiceState(item);
          const { Icon: SeatIcon } = agentVisualSpec(item.agentId);
          const title = agentByAgentId(item.agentId).titles[uiLang];
          const selected = agent.agentNumber === item.agentNumber;
          return (
            <div className="agent-folio-seat" key={item.agentId} data-seat={item.agentNumber}
              style={themeStyle(item)} data-selected={selected} data-state={itemState}>
              <button type="button" className="agent-folio-pick" data-testid={`agent-folio-select-${item.agentNumber}`}
                aria-label={`${title} · ${item.personaName}`} aria-pressed={selected}
                aria-controls={panelId} onClick={() => select(item)}
                onKeyDown={event => {
                  const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
                  if (!step) return;
                  event.preventDefault();
                  const next = agents[(idx + step + agents.length) % agents.length];
                  select(next);
                  const horizontalRail = Boolean(rail.current && rail.current.scrollWidth > rail.current.clientWidth);
                  rail.current?.querySelector<HTMLButtonElement>(`[data-seat="${next.agentNumber}"] .agent-folio-pick`)?.focus({ preventScroll: horizontalRail });
                }}>
                <span className="agent-folio-index-mark" aria-hidden><SeatIcon /></span>
                <span className="agent-folio-discipline">{title}</span>
              </button>
              <button type="button" className="agent-folio-quick-listen" data-testid={`studio-agent-${item.agentNumber}-voice`}
                aria-label={`${audioLabel(itemState)} · ${item.personaName}`} title={`${audioLabel(itemState)} · ${item.personaName}`}
                aria-pressed={itemState === 'playing'} aria-busy={itemState === 'loading'}
                onClick={() => { select(item); onListen(item); }}>
                <AudioGlyph state={itemState} />
              </button>
            </div>
          );
        })}
      </div>

      <article id={panelId} className="agent-folio-report" key={agent.agentId} data-testid="agent-folio-report"
        aria-labelledby={`${panelId}-title`} data-agent-number={agent.agentNumber} data-state={state} style={themeStyle(agent)}>
        <div className="agent-folio-cover">
          <div aria-hidden className="agent-folio-seal"><span className="agent-folio-intaglio"><Icon /></span></div>
          <div className="agent-folio-byline">
            <p className="agent-folio-kicker">{entry.titles[uiLang]}</p>
            <h5 id={`${panelId}-title`} lang={lang}>{agent.personaName}</h5>
            {agent.roleBadge && <p className="agent-folio-role" lang={lang}>{agent.roleBadge}</p>}
          </div>
          <span className="agent-folio-evidence">{formatAgentEvidenceLabel(agent, uiLang)}</span>
        </div>
        <div className="agent-folio-transport">
          <button type="button" className="agent-folio-play" data-testid="agent-folio-play" aria-busy={state === 'loading'}
            aria-pressed={state === 'playing'} onClick={() => onListen(agent)}>
            <AudioGlyph state={state} />{audioLabel(state)}
          </button>
          {agent.agentId === 'executive_synthesis' && (
            <button type="button" className="agent-folio-master" data-testid="agent-folio-full-bayan" onClick={onFullBayan}>
              <Headphones aria-hidden />{copy.master}
            </button>
          )}
          {state === 'playing' && (
            <div className="agent-folio-ribbon" aria-hidden>
              <StudioAcousticVisualizer mode="ribbon" height={24} active ribbonInk={accentHex} testId="agent-folio-playing-ribbon" />
            </div>
          )}
        </div>
        {state === 'failed' && voiceError && <p className="agent-folio-error" role="alert">{voiceError}</p>}
        {currentLine && state === 'playing' && (
          <div className="agent-folio-current-line"><span>{copy.reading}</span><p lang={lang} dir="auto"><AgentScriptText text={currentLine} /></p></div>
        )}
        <div className="agent-folio-page" lang={lang}>
          {headline && headline !== lead && <h6 dir="auto"><AgentScriptText text={headline} /></h6>}
          {lead && <p dir="auto"><AgentScriptText text={lead} /></p>}
          {rest.length > 0 && <details className="agent-folio-continuation">
            <summary lang={uiLang}>{copy.more}<ChevronDown aria-hidden /></summary>
            {rest.map((paragraph, i) => <p dir="auto" key={i}><AgentScriptText text={paragraph} /></p>)}
          </details>}
          {agent.arabicQuote?.trim() && (
            <blockquote>
              <p dir={arabicOnlyQuote ? 'rtl' : 'auto'} lang={arabicOnlyQuote ? 'ar' : lang}><AgentScriptText text={agent.arabicQuote} /></p>
              {agent.arabicReference && <cite dir="auto">{agent.arabicReference}</cite>}
            </blockquote>
          )}
          {hasPoints && <details className="agent-folio-notes">
            <summary lang={uiLang}>{copy.points} <span>{agent.keyPoints.length}</span><ChevronDown aria-hidden /></summary>
            <ul>{agent.keyPoints.filter(point => point.trim()).map((point, i) => <li key={i} dir="auto"><AgentScriptText text={point} /></li>)}</ul>
          </details>}
          {citations.length > 0 && <details className="agent-folio-notes">
            <summary lang={uiLang}>{copy.sources} <span>{citations.length}</span><ChevronDown aria-hidden /></summary>
            <ul>{citations.map(cite => <li key={cite} dir="auto"><AgentScriptText text={cite} /></li>)}</ul>
          </details>}
        </div>
      </article>
      </div>
    </section>
  );
}
