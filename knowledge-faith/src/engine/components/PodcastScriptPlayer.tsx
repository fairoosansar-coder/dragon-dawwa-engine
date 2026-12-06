import React, { useState, useEffect, useRef } from 'react';
import { 
  Play, 
  Pause, 
  RotateCcw, 
  SkipForward,
  SkipBack,
  Volume2, 
  Radio, 
  Copy, 
  Check, 
  FileText, 
  Mic, 
  Music, 
  Disc3, 
  Sparkles,
  Sliders,
  Bell,
  Activity,
  Layers,
  Download,
  Bot,
  Zap,
  Loader2,
  Share2
} from 'lucide-react';
import { audioStudio, StudioFxType } from '../utils/audioStudio';
import { withoutVanakkam } from '../utils/tamilGreeting';
import { cancelBrowserSpeech } from '../utils/browserVoice';
import { concatWavBase64, decodeBase64, downloadBytes, readResponseBytes } from '../../lib/episodeWav.ts';
import { publishFaithWallPost } from '../../lib/verseShare.ts';
import type { Lang } from '../../shared/sources.ts';

interface PodcastScriptPlayerProps {
  script: string;
  executiveReport: string;
  onShare?: () => void;
  /** When false, Gemini is off — Play shows an error instead of the robotic system voice. */
  neuralVoice?: boolean;
  language?: Lang;
  audioReady?: boolean;
  savedClips?: Record<string, string>;
  onClip?: (index: number, audio: string) => void;
}

export type PersonaId = 
  | 'Host' 
  | 'Dr. Tariq al-Mansoor' 
  | 'Dr. Layla al-Kasimi' 
  | 'Shaykh Imran al-Hasani' 
  | 'Dr. Zainab al-Mubarak' 
  | 'Shaykh Yusuf al-Azhari' 
  | 'Dr. Amina al-Kindi'
  | 'Shaykh Farhan al-Rashed'
  | 'Narrator';

interface DialogueItem {
  id: number;
  type: 'speech' | 'cue';
  speaker: PersonaId;
  speakerName: string;
  role: string;
  text: string;
  soundEffect: StudioFxType;
  cueDetail?: string;
  addressedTo?: string;
}

export const PodcastScriptPlayer: React.FC<PodcastScriptPlayerProps> = ({
  script,
  executiveReport,
  onShare,
  neuralVoice = true,
  language = 'en',
  audioReady = false,
  savedClips,
  onClip,
}) => {
  const [activeTab, setActiveTab] = useState<'podcast' | 'report'>('podcast');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentItemIndex, setCurrentItemIndex] = useState<number>(-1);
  const [copied, setCopied] = useState(false);
  const [speechRate, setSpeechRate] = useState<number>(1.0);
  const [soundFxEnabled, setSoundFxEnabled] = useState<boolean>(true);
  const useGeminiVoice = neuralVoice;
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [isSynthesizing, setIsSynthesizing] = useState<boolean>(false);
  const [testingPersonaVoice, setTestingPersonaVoice] = useState<PersonaId | null>(null);
  const [imranVoice, setImranVoice] = useState<string>('Orus');
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [wallPosted, setWallPosted] = useState(false);

  const handlePublishPodcastToWall = async () => {
    const firstSpeech = dialogueItems.find(d => d.type === 'speech')?.text || executiveReport.slice(0, 240);
    await publishFaithWallPost({
      type: 'podcast',
      podcastId: `roundtable-${Date.now()}`,
      podcastTitle: '7-Agent Hadith & Source Verification Roundtable',
      podcastDuration: '06:30',
      podcastCitations: ['7-Agent Transmission Audit', 'Kutub al-Sittah'],
      verse: {
        surah: 1,
        ayah: 1,
        surahName: 'Roundtable Studio',
        arabic: 'طَلَبُ الْعِلْمِ فَرِيضَةٌ',
        translation: firstSpeech,
      },
      lang: language,
      url: '#/hadith/research',
      reflection: firstSpeech.slice(0, 260),
      theme: 'emerald',
    });
    setWallPosted(true);
    window.setTimeout(() => setWallPosted(false), 4000);
  };

  const isPlayingRef = useRef<boolean>(false);
  const currentItemIndexRef = useRef<number>(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const audioCacheRef = useRef<Map<number, string>>(new Map());
  const pendingFetchesRef = useRef<Map<number, Promise<string | null>>>(new Map());
  const preloadedAudioElementsRef = useRef<Map<number, HTMLAudioElement>>(new Map());
  const generationRef = useRef(0);
  const onClipRef = useRef(onClip);
  onClipRef.current = onClip;

  useEffect(() => {
    generationRef.current += 1;
    currentAudioRef.current?.pause();
    currentAudioRef.current = null;
    isPlayingRef.current = false;
    setIsPlaying(false);
  }, [script, language]);

  useEffect(() => {
    if (!savedClips) return;
    for (const [index, audio] of Object.entries(savedClips)) {
      if (audio) audioCacheRef.current.set(Number(index), audio);
    }
  }, [savedClips]);

  // Allows switching Shaykh Imran's voice profile with instant cache invalidation
  const handleImranVoiceChange = (newVoice: string) => {
    setImranVoice(newVoice);
    audioCacheRef.current.clear();
    preloadedAudioElementsRef.current.clear();
    pendingFetchesRef.current.clear();
  };

  // Persona configurations matching master Python Voice Map and Gemini Prebuilt Voices
  const personasConfig: Record<PersonaId, { 
    name: string; 
    role: string; 
    geminiVoice: string;
    voiceTag: string; 
    gender: 'M' | 'F';
    color: string; 
    bg: string; 
    border: string; 
    pitch: number; 
    rate: number;
    avatar: string;
    isAnchor?: boolean;
  }> = {
    'Host': {
      name: 'Brother Feroz (Host)',
      role: 'Executive Anchor & Lead Moderator',
      geminiVoice: 'Puck',
      voiceTag: 'Gemini Puck (Deep, warm, executive)',
      gender: 'M',
      color: 'text-amber-400',
      bg: 'bg-amber-950/60',
      border: 'border-amber-500/50',
      pitch: 1.0,
      rate: 1.02,
      avatar: '🎙️',
      isAnchor: true
    },
    'Dr. Tariq al-Mansoor': {
      name: 'Dr. Tariq al-Mansoor',
      role: 'Takhrij & Source Detective (Agent 1)',
      geminiVoice: 'Fenrir',
      voiceTag: 'Gemini Fenrir (Energetic male analyst)',
      gender: 'M',
      color: 'text-emerald-400',
      bg: 'bg-emerald-950/60',
      border: 'border-emerald-500/50',
      pitch: 0.90,
      rate: 1.0,
      avatar: 'T'
    },
    'Dr. Layla al-Kasimi': {
      name: 'Dr. Layla al-Kasimi',
      role: 'Senior Transmission Specialist (Agent 2)',
      geminiVoice: 'Kore',
      voiceTag: 'Gemini Kore (Articulate female specialist)',
      gender: 'F',
      color: 'text-cyan-400',
      bg: 'bg-cyan-950/60',
      border: 'border-cyan-500/50',
      pitch: 1.25,
      rate: 1.0,
      avatar: 'L'
    },
    'Shaykh Imran al-Hasani': {
      name: 'Shaykh Imran al-Hasani',
      role: 'Character Judge & Rijal Critic (Agent 3)',
      geminiVoice: imranVoice,
      voiceTag: imranVoice === 'Orus' 
        ? 'Gemini Orus (Dignified classical orator)' 
        : `Gemini ${imranVoice} (Biographical Rijal Critic)`,
      gender: 'M',
      color: 'text-purple-400',
      bg: 'bg-purple-950/60',
      border: 'border-purple-500/50',
      pitch: 0.95,
      rate: 1.0,
      avatar: 'I'
    },
    'Dr. Zainab al-Mubarak': {
      name: 'Dr. Zainab al-Mubarak',
      role: 'Shawahid & Defect Scanner (Agent 4)',
      geminiVoice: 'Zephyr',
      voiceTag: 'Gemini Zephyr (Sharp female investigator)',
      gender: 'F',
      color: 'text-pink-400',
      bg: 'bg-pink-950/60',
      border: 'border-pink-500/50',
      pitch: 1.20,
      rate: 1.0,
      avatar: 'Z'
    },
    'Shaykh Yusuf al-Azhari': {
      name: 'Shaykh Yusuf al-Azhari',
      role: 'Master Bayan & Synthesis (Agent 07)',
      geminiVoice: 'Leda',
      voiceTag: 'Gemini Leda (Measured, authoritative scholar)',
      gender: 'M',
      color: 'text-indigo-400',
      bg: 'bg-indigo-950/60',
      border: 'border-indigo-500/50',
      pitch: 0.85,
      rate: 0.95,
      avatar: 'Y'
    },
    'Dr. Amina al-Kindi': {
      name: 'Dr. Amina al-Kindi',
      role: 'Deep Research & Source Verification (Agent 7)',
      geminiVoice: 'Aoede',
      voiceTag: 'Gemini Aoede (Clear, evidence-grounded researcher)',
      gender: 'F',
      color: 'text-teal-400',
      bg: 'bg-teal-950/60',
      border: 'border-teal-500/50',
      pitch: 1.10,
      rate: 1.0,
      avatar: 'A'
    },
    'Shaykh Farhan al-Rashed': {
      name: 'Shaykh Farhan al-Rashed',
      role: 'Contemporary Fatwa & Field Research Lead',
      geminiVoice: 'Charon',
      voiceTag: 'Gemini Charon (Contemporary Fatwa Synthesizer)',
      gender: 'M',
      color: 'text-sky-400',
      bg: 'bg-sky-950/60',
      border: 'border-sky-500/50',
      pitch: 0.92,
      rate: 0.98,
      avatar: 'F'
    },
    'Narrator': {
      name: 'Prime Dragon Radio Desk',
      role: 'Studio Announcer',
      geminiVoice: 'Puck',
      voiceTag: 'Gemini Puck (Standard Studio)',
      gender: 'M',
      color: 'text-slate-300',
      bg: 'bg-slate-900',
      border: 'border-slate-700',
      pitch: 1.0,
      rate: 1.0,
      avatar: '📻'
    }
  };

  // Helper to map text lines to structured audio FX
  const detectFx = (line: string): StudioFxType => {
    const l = line.toLowerCase();
    if (l.includes('intro up') || l.includes('intro music') || l.includes('intro theme')) return 'intro_music';
    if (l.includes('bismillah') || l.includes('opening cue') || l.includes('vocal cue') || l.includes('spiritual cue')) return 'bismillah_cue';
    if (l.includes('outro music') || l.includes('outro theme')) return 'outro_music';
    if (l.includes('drum') || l.includes('thud')) return 'dramatic_drum';
    if (l.includes('chime') || l.includes('bell')) return 'soft_chime';
    if (l.includes('paper') || l.includes('pencil') || l.includes('rustle')) return 'paper_rustle';
    return 'none';
  };

  // Parse structured script lines into dialogues and audio cues
  const dialogueItems: DialogueItem[] = React.useMemo(() => {
    const spokenScript = withoutVanakkam(script);
    if (!spokenScript) return [];

    const rawBlocks = spokenScript.split('\n').filter((l) => l.trim().length > 0);
    const result: DialogueItem[] = [];

    for (let i = 0; i < rawBlocks.length; i++) {
      const line = rawBlocks[i].trim();

      // Check if line is an audio cue
      if (line.startsWith('[AUDIO CUE:') || line.startsWith('[FX:') || line.startsWith('[CUE:')) {
        const cueDetail = line.replace(/^\[(AUDIO CUE|FX|CUE):\s*/i, '').replace(/\]$/, '');
        const soundEffect = detectFx(line);
        result.push({
          id: i,
          type: 'cue',
          speaker: 'Narrator',
          speakerName: 'Sound Design & Studio FX',
          role: 'Atmosphere Engine',
          text: line,
          soundEffect,
          cueDetail
        });
        continue;
      }

      // Check personas
      const upper = line.toUpperCase();
      let detectedSpeaker: PersonaId = 'Narrator';
      let speechText = line;

      if (
        upper.startsWith('BROTHER FEROZ (HOST):') ||
        upper.startsWith('BROTHER FEROZ:') ||
        upper.startsWith('FEROZ:') ||
        upper.startsWith('ANCHOR:') ||
        upper.startsWith('HOST (BROTHER FEROZ):') ||
        upper.startsWith('HOST:') ||
        upper.startsWith('HOST (') ||
        upper.startsWith('HOST 2:') ||
        upper.startsWith('HOST 2 (')
      ) {
        detectedSpeaker = 'Host';
        speechText = line.replace(/^(BROTHER\s+FEROZ(\s*\([^)]*\))?|FEROZ|ANCHOR|HOST\s*2(\s*\([^)]*\))?|HOST(\s*\([^)]*\))?):\s*/i, '');
      } else if (
        upper.startsWith('DR. TARIQ:') ||
        upper.startsWith('DR. TARIQ AL-MANSOOR:') ||
        upper.startsWith('TARIQ:') ||
        upper.startsWith('HOST 1 (DR. TARIQ):') ||
        upper.startsWith('HOST 1:')
      ) {
        detectedSpeaker = 'Dr. Tariq al-Mansoor';
        speechText = line.replace(/^(HOST\s*1(\s*\([^)]*\))?|(DR\.\s*)?TARIQ(\s+AL-MANSOOR)?):\s*/i, '');
      } else if (
        upper.startsWith('DR. LAYLA:') ||
        upper.startsWith('DR. LAYLA (') ||
        upper.startsWith('DR. LAYLA AL-KASIMI:') ||
        upper.startsWith('DR. LAYLA AL-QASIMI:') ||
        upper.startsWith('LAYLA:')
      ) {
        detectedSpeaker = 'Dr. Layla al-Kasimi';
        speechText = line.replace(/^((DR\.\s*)?LAYLA(\s+AL-KASIMI|\s+AL-QASIMI)?(\s*\([^)]*\))?):\s*/i, '');
      } else if (
        upper.startsWith('SHAYKH IMRAN:') ||
        upper.startsWith('SHAYKH IMRAN AL-HASANI:') ||
        upper.startsWith('SHEIKH IMRAN:') ||
        upper.startsWith('SHEIKH IMRAN AL-HASANI:') ||
        upper.startsWith('IMRAN:')
      ) {
        detectedSpeaker = 'Shaykh Imran al-Hasani';
        speechText = line.replace(/^((SHAYKH\s*|SHEIKH\s*)?IMRAN(\s+AL-HASANI)?):\s*/i, '');
      } else if (
        upper.startsWith('DR. ZAINAB:') ||
        upper.startsWith('DR. ZAINAB (') ||
        upper.startsWith('DR. ZAINAB AL-MUBARAK:') ||
        upper.startsWith('ZAINAB:')
      ) {
        detectedSpeaker = 'Dr. Zainab al-Mubarak';
        speechText = line.replace(/^((DR\.\s*)?ZAINAB(\s+AL-MUBARAK)?(\s*\([^)]*\))?):\s*/i, '');
      } else if (
        upper.startsWith('SHAYKH YUSUF:') ||
        upper.startsWith('SHAYKH YUSUF AL-AZHARI:') ||
        upper.startsWith('SHEIKH YUSUF:') ||
        upper.startsWith('SHEIKH YUSUF AL-AZHARI:') ||
        upper.startsWith('YUSUF:')
      ) {
        detectedSpeaker = 'Shaykh Yusuf al-Azhari';
        speechText = line.replace(/^((SHAYKH\s*|SHEIKH\s*)?YUSUF(\s+AL-AZHARI)?):\s*/i, '');
      } else if (
        upper.startsWith('SHAYKH FARHAN:') ||
        upper.startsWith('SHAYKH FARHAN (') ||
        upper.startsWith('SHAYKH FARHAN AL-RASHED:') ||
        upper.startsWith('SHEIKH FARHAN:') ||
        upper.startsWith('FARHAN:')
      ) {
        detectedSpeaker = 'Shaykh Farhan al-Rashed';
        speechText = line.replace(/^((SHAYKH\s*|SHEIKH\s*)?FARHAN(\s+AL-RASHED)?(\s*\([^)]*\))?):\s*/i, '');
      } else if (
        upper.startsWith('DR. AMINA:') ||
        upper.startsWith('DR. AMINA AL-KINDI:') ||
        upper.startsWith('AMINA:') ||
        upper.startsWith('AGENT 7:')
      ) {
        detectedSpeaker = 'Dr. Amina al-Kindi';
        speechText = line.replace(/^(AGENT\s*7|(DR\.\s*)?AMINA(\s+AL-KINDI)?):\s*/i, '');
      }

      // Detect if a specific scholar or the anchor is addressed in this speech
      let addressedTo: string | undefined = undefined;
      const lowerText = speechText.toLowerCase();
      if (detectedSpeaker !== 'Host' && (lowerText.includes('brother feroz') || lowerText.includes('feroz') || lowerText.includes('anchor') || lowerText.includes('ஃபெரோஸ்') || lowerText.includes('ෆෙරෝස්'))) {
        addressedTo = 'Brother Feroz (Anchor)';
      } else if (lowerText.includes('amina') || lowerText.includes('அமீனா') || lowerText.includes('අමීනා')) {
        addressedTo = 'Dr. Amina al-Kindi';
      } else if (lowerText.includes('tariq') || lowerText.includes('தாரிக்')) {
        addressedTo = 'Dr. Tariq al-Mansoor';
      } else if (lowerText.includes('layla')) {
        addressedTo = 'Dr. Layla al-Kasimi';
      } else if (lowerText.includes('imran')) {
        addressedTo = 'Shaykh Imran al-Hasani';
      } else if (lowerText.includes('zainab')) {
        addressedTo = 'Dr. Zainab al-Mubarak';
      } else if (lowerText.includes('yusuf')) {
        addressedTo = 'Shaykh Yusuf al-Azhari';
      } else if (lowerText.includes('farhan') || lowerText.includes('ஃபர்ஹான்') || lowerText.includes('ෆර්හාන්')) {
        addressedTo = 'Shaykh Farhan al-Rashed';
      }

      const pConfig = personasConfig[detectedSpeaker];
      // Keep empty speaker-label turns in the array so saved clip / audioCache indices
      // stay aligned; hide them at render time (playback already auto-advances empty text).
      result.push({
        id: i,
        type: 'speech',
        speaker: detectedSpeaker,
        speakerName: pConfig.name,
        role: pConfig.role,
        text: speechText.trim(),
        soundEffect: 'none',
        addressedTo
      });
    }

    return result;
  }, [script]);

  /**
   * Thematic chapter pills for jump-to-moment.
   * Uses this hadith player's personasConfig roles — not the Seven-Agent
   * research-board cast (where Zainab/Amina can be science foresight).
   * Here: Zainab = Shawahid/defects, Amina = source verification → Scriptural.
   */
  const dialogueChapters = React.useMemo(() => {
    const speech = dialogueItems
      .map((item, index) => ({ item, index }))
      .filter(entry => entry.item.type === 'speech' && Boolean(entry.item.text.trim()));
    if (!speech.length) return [] as Array<{ title: string; index: number }>;
    const chapterFor = (speaker: string, role: string, indexInSpeech: number, total: number): string => {
      if (indexInSpeech === 0) return 'Opening';
      const s = speaker.toLowerCase();
      const blob = `${s} ${role.toLowerCase()}`;
      const isHost = /host|feroz|narrator|anchor/.test(s);
      // Only a host closing turn is "Close". Broadcast scripts often end on a specialist.
      if (indexInSpeech === total - 1 && isHost) return 'Close';
      if (isHost) {
        const prev = speech[indexInSpeech - 1];
        if (!prev) return 'Scriptural Evidence';
        return chapterFor(prev.item.speaker, prev.item.role, Math.max(0, indexInSpeech - 1), total);
      }
      // Hadith-desk jurisprudence / legal weight / contemporary fatwa.
      if (/farhan|yusuf|fiqh|consensus|legal weight|verdict|fatwa/.test(blob)) {
        return 'Jurisprudence & Hikmah';
      }
      // Only a true modern/science lane — never Zainab Shawahid or Amina Agent-7 verification.
      if (/science foresight|modern(?:[-\s]?world|[-\s]?science)|1-step-ahead|empirical/.test(blob)) {
        return 'Modern Application';
      }
      // Tariq takhrij, Layla isnad, Imran rijal, Zainab shawahid/defects, Amina source research.
      return 'Scriptural Evidence';
    };
    const stamped = speech.map((entry, speechIndex) => ({
      index: entry.index,
      title: chapterFor(entry.item.speaker, entry.item.role, speechIndex, speech.length),
    }));
    const seen = new Set<string>();
    const chips: Array<{ title: string; index: number }> = [];
    for (const row of stamped) {
      if (seen.has(row.title)) continue;
      seen.add(row.title);
      chips.push(row);
    }
    return chips;
  }, [dialogueItems]);

  // Pre-fetch next Gemini TTS audio clip in the background for 0ms latency
  // Automatically pre-loads host 2 / next speaker as soon as host 1 starts speaking
  const prefetchNextGeminiVoice = async (nextIndex: number) => {
    if (!useGeminiVoice || nextIndex >= dialogueItems.length) return;
    const nextItem = dialogueItems[nextIndex];
    if (nextItem.type !== 'speech') {
      // If next is a cue, also prefetch the one right after it
      if (nextIndex + 1 < dialogueItems.length) {
        prefetchNextGeminiVoice(nextIndex + 1);
      }
      return;
    }

    if (audioCacheRef.current.has(nextIndex) || pendingFetchesRef.current.has(nextIndex)) return;

    const clean = nextItem.text.replace(/\[[^\]]+\]/g, '').trim();
    if (!clean) return;

    const targetVoice = personasConfig[nextItem.speaker]?.geminiVoice;

    const generationAtFetch = generationRef.current;
    const fetchPromise = (async () => {
      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: clean,
            speaker: nextItem.speaker,
            voiceName: targetVoice,
            lang: language,
          })
        });
        if (res.ok) {
          const data = await res.json();
          if (data.audioBase64 && generationAtFetch === generationRef.current) {
            audioCacheRef.current.set(nextIndex, data.audioBase64);
            onClipRef.current?.(nextIndex, data.audioBase64);
            // Pre-create and buffer the HTMLAudioElement so it is 100% ready to run instantly
            const preloadedAudio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
            preloadedAudio.preload = 'auto';
            preloadedAudioElementsRef.current.set(nextIndex, preloadedAudio);
            return data.audioBase64;
          }
        }
        return null;
      } catch (err) {
        console.warn(`Background pre-fetch for speaker ${nextItem.speaker} failed:`, err);
        return null;
      } finally {
        pendingFetchesRef.current.delete(nextIndex);
      }
    })();

    pendingFetchesRef.current.set(nextIndex, fetchPromise);
  };

  // Fetch or retrieve Gemini Neural voice audio
  const getGeminiAudioForLine = async (index: number, text: string, speaker: string): Promise<string> => {
    const generationAtFetch = generationRef.current;
    if (audioCacheRef.current.has(index)) {
      return audioCacheRef.current.get(index)!;
    }

    // If already in flight via background prefetch, await the ongoing promise!
    if (pendingFetchesRef.current.has(index)) {
      const ongoing = await pendingFetchesRef.current.get(index);
      if (ongoing) return ongoing;
    }

    try {
      setIsSynthesizing(true);
      const targetVoice = personasConfig[speaker as PersonaId]?.geminiVoice;
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, speaker, voiceName: targetVoice, lang: language })
      });

      if (!res.ok) {
        const problem = await res.json().catch(() => ({}));
        throw new Error(problem.error || `Gemini voice request failed (${res.status}).`);
      }

      const data = await res.json();
      if (data.audioBase64) {
        if (generationRef.current !== generationAtFetch) return data.audioBase64;
        audioCacheRef.current.set(index, data.audioBase64);
        onClipRef.current?.(index, data.audioBase64);
        return data.audioBase64;
      }
      throw new Error('Gemini returned no audio.');
    } catch (err) {
      throw err instanceof Error ? err : new Error('Gemini neural voice failed.');
    } finally {
      setIsSynthesizing(false);
    }
  };

  const stopForVoiceError = () => {
    isPlayingRef.current = false;
    setIsPlaying(false);
    setVoiceError(previous => previous || 'Gemini audio could not play. Press Play to retry.');
  };

  // Animated Audio Visualizer Canvas Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let phase = 0;
    const render = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const barCount = 38;
      const barWidth = canvas.width / barCount - 2;

      for (let i = 0; i < barCount; i++) {
        let height = 4;
        if (isPlaying) {
          const factor = Math.sin(i * 0.35 + phase) * Math.cos(i * 0.15 - phase * 0.5);
          height = Math.max(4, Math.abs(factor) * 24 + (Math.random() * 8));
        }

        const x = i * (barWidth + 2);
        const y = (canvas.height - height) / 2;

        const gradient = ctx.createLinearGradient(0, y, 0, y + height);
        gradient.addColorStop(0, '#f59e0b');
        gradient.addColorStop(0.5, '#10b981');
        gradient.addColorStop(1, '#06b6d4');

        ctx.fillStyle = gradient;
        ctx.fillRect(x, y, barWidth, height);
      }

      phase += 0.12;
      animationFrameRef.current = requestAnimationFrame(render);
    };

    render();

    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, [isPlaying]);

  const sampleVoicePhrases: Record<PersonaId, string> = {
    'Host': 'Peace be upon you and welcome to Dragon Dawwa Live. I am Brother Feroz.',
    'Dr. Tariq al-Mansoor': 'Greetings, I am Dr. Tariq al-Mansoor, source detective analyzing Hadith variants.',
    'Dr. Layla al-Kasimi': 'Peace be upon you. I am Dr. Layla al-Kasimi, senior transmission chain specialist.',
    'Shaykh Imran al-Hasani': 'Greetings. I am Shaykh Imran al-Hasani, biographical critic of narrator integrity.',
    'Dr. Zainab al-Mubarak': 'Hello, I am Dr. Zainab al-Mubarak, investigating hidden textual defects.',
    'Shaykh Yusuf al-Azhari': 'Peace and blessings. I am Shaykh Yusuf al-Azhari, scholars verdicts and legal grading master.',
    'Dr. Amina al-Kindi': 'Assalamu alaikum. I am Dr. Amina al-Kindi, HadeethEnc source research specialist.',
    'Shaykh Farhan al-Rashed': 'Assalamu alaikum. I am Shaykh Farhan al-Rashed, contemporary fatwa and field research synthesizer.',
    'Narrator': 'Prime Dragon Radio Studio audio desk online.'
  };

  // Main playback step: Gemini Voice Model first with audio FX and seamless chain progression
  const playDialogueStep = async (index: number) => {
    // If playback has been paused or cancelled, stop immediately
    if (!isPlayingRef.current) return;

    // Stop any currently playing audio
    if (currentAudioRef.current) {
      currentAudioRef.current.pause();
      currentAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      cancelBrowserSpeech();
    }

    if (index >= dialogueItems.length) {
      isPlayingRef.current = false;
      setIsPlaying(false);
      setCurrentItemIndex(-1);
      currentItemIndexRef.current = -1;
      return;
    }

    setCurrentItemIndex(index);
    currentItemIndexRef.current = index;
    const item = dialogueItems[index];

    // Scroll active line into view smoothly
    const activeEl = document.getElementById(`dialogue-item-${index}`);
    if (activeEl) {
      activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    // Handle audio cue block (Intro sting, chimes, drums, outro)
    if (item.type === 'cue') {
      // Pre-fetch the upcoming speaker line in the background while music plays
      if (index + 1 < dialogueItems.length) {
        prefetchNextGeminiVoice(index + 1);
      }

      if (soundFxEnabled && item.soundEffect !== 'none') {
        setIsSynthesizing(true);
        try {
          await audioStudio.playFx(item.soundEffect);
        } catch (fxErr) {
          console.warn('Audio FX error:', fxErr);
        } finally {
          setIsSynthesizing(false);
        }
      }

      // CRITICAL: Immediately advance to the first speech line if playback is still active!
      if (isPlayingRef.current) {
        playDialogueStep(index + 1);
      }
      return;
    }

    // Clean text of parenthetical stage directions
    const cleanSpeech = item.text.replace(/\[[^\]]+\]/g, '').trim();
    if (!cleanSpeech) {
      if (isPlayingRef.current) playDialogueStep(index + 1);
      return;
    }

    // Trigger pre-fetch of the next line (Host 2 / subsequent speaker) and lookahead line
    prefetchNextGeminiVoice(index + 1);
    if (index + 2 < dialogueItems.length) {
      prefetchNextGeminiVoice(index + 2);
    }

    const onStepEnded = () => {
      if (isPlayingRef.current) {
        playDialogueStep(index + 1);
      }
    };

    if (useGeminiVoice) {
      try {
        let audio: HTMLAudioElement | null = preloadedAudioElementsRef.current.get(index) || null;

        if (!audio) {
          const generationAtPlay = generationRef.current;
          const base64Audio = await getGeminiAudioForLine(index, cleanSpeech, item.speaker);
          if (!isPlayingRef.current || generationAtPlay !== generationRef.current) return;
          if (base64Audio) {
            audio = new Audio(`data:audio/wav;base64,${base64Audio}`);
          }
        }

        if (!audio) {
          throw new Error('Gemini returned no audio.');
        }

        currentAudioRef.current = audio;
        audio.playbackRate = speechRate;
        audio.onended = onStepEnded;
        audio.onerror = () => {
          if (isPlayingRef.current) {
            setVoiceError('Gemini audio could not play. The robotic system voice is not used. Press Play to retry.');
            stopForVoiceError();
          }
        };
        await audio.play();
        return;
      } catch (err) {
        if (!isPlayingRef.current) return;
        const message = err instanceof Error ? err.message : 'Gemini neural voice failed.';
        setVoiceError(`${message} The robotic system voice is not used. Press Play to retry.`);
        stopForVoiceError();
        return;
      }
    }

    setVoiceError(
      'Live spoken audio is not available on this server.',
    );
    stopForVoiceError();
  };

  const handleTogglePlay = () => {
    setVoiceError(null);
    if (isPlayingRef.current) {
      isPlayingRef.current = false;
      setIsPlaying(false);
      if (currentAudioRef.current) {
        currentAudioRef.current.pause();
        currentAudioRef.current = null;
      }
      cancelBrowserSpeech();
    } else {
      isPlayingRef.current = true;
      setIsPlaying(true);
      const nextIdx = currentItemIndexRef.current >= 0 ? currentItemIndexRef.current : 0;
      playDialogueStep(nextIdx);
    }
  };

  const handlePlayFromLine = (index: number) => {
    if (currentAudioRef.current) {
      currentAudioRef.current.pause();
      currentAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      cancelBrowserSpeech();
    }
    isPlayingRef.current = true;
    setIsPlaying(true);
    playDialogueStep(index);
  };

  const handleNextLine = () => {
    const nextIdx = currentItemIndexRef.current + 1;
    if (nextIdx < dialogueItems.length) {
      handlePlayFromLine(nextIdx);
    }
  };

  const handlePrevLine = () => {
    const prevIdx = Math.max(0, currentItemIndexRef.current - 1);
    handlePlayFromLine(prevIdx);
  };

  const handleTestPersonaVoice = async (personaId: PersonaId) => {
    if (currentAudioRef.current) {
      currentAudioRef.current.pause();
      currentAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      cancelBrowserSpeech();
    }
    setVoiceError(null);
    setTestingPersonaVoice(personaId);
    try {
      const phrase = sampleVoicePhrases[personaId];
      if (!useGeminiVoice) {
        throw new Error(
          'Live spoken audio is not available on this server.',
        );
      }
      const targetVoice = personasConfig[personaId]?.geminiVoice;
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: phrase, speaker: personaId, voiceName: targetVoice, lang: language })
      });
      if (!res.ok) {
        const problem = await res.json().catch(() => ({}));
        throw new Error(problem.error || `Gemini voice request failed (${res.status}).`);
      }
      const data = await res.json();
      if (!data.audioBase64) {
        throw new Error('Gemini returned no audio.');
      }
      const audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
      currentAudioRef.current = audio;
      audio.onended = () => setTestingPersonaVoice(null);
      audio.onerror = () => setTestingPersonaVoice(null);
      await audio.play();
      return;
    } catch (err) {
      setVoiceError(
        `${err instanceof Error ? err.message : 'Voice preview failed.'} The robotic system voice is not used.`,
      );
    }
    setTestingPersonaVoice(null);
  };

  const handleReset = () => {
    isPlayingRef.current = false;
    setIsPlaying(false);
    setCurrentItemIndex(-1);
    currentItemIndexRef.current = -1;
    if (currentAudioRef.current) {
      currentAudioRef.current.pause();
      currentAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      cancelBrowserSpeech();
    }
  };

  useEffect(() => {
    return () => {
      if (currentAudioRef.current) {
        currentAudioRef.current.pause();
        currentAudioRef.current = null;
      }
      cancelBrowserSpeech();
    };
  }, []);

  // Helper to highlight addressed names in radio conversation
  const renderDialogueTextWithHighlights = (text: string) => {
    const namePattern = /\b(Brother Feroz|Feroz|Dr\.\s*Tariq(\s+al-Mansoor)?|Tariq|Dr\.\s*Layla(\s+al-Kasimi|\s+al-Qasimi)?|Layla|Shaykh\s*Imran(\s+al-Hasani)?|Sheikh\s*Imran(\s+al-Hasani)?|Imran|Dr\.\s*Zainab(\s+al-Mubarak)?|Zainab|Shaykh\s*Yusuf(\s+al-Azhari)?|Sheikh\s*Yusuf(\s+al-Azhari)?|Yusuf|Shaykh\s*Farhan(\s+al-Rashed)?|Farhan|Dr\.\s*Amina(\s+al-Kindi)?|Amina)\b/gi;
    const parts: React.ReactNode[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = namePattern.exec(text)) !== null) {
      if (match.index > lastIndex) {
        parts.push(text.substring(lastIndex, match.index));
      }
      const matchedName = match[0];
      const isAnchor = /feroz/i.test(matchedName);
      parts.push(
        <span
          key={match.index}
          style={{
            backgroundColor: isAnchor ? '#FEF3C7' : '#E8F2EC',
            color: isAnchor ? '#78350F' : '#073C30',
          }}
          className={`inline-block rounded border px-1.5 py-0.5 text-[13px] font-bold transition-colors sm:text-[14px] ${
            isAnchor
              ? 'border-amber-400 bg-amber-100 text-[#78350F]'
              : 'border-emerald-700/30 bg-[#E8F2EC] text-[#073C30]'
          }`}
          title={isAnchor ? 'Addressing Anchor Brother Feroz' : `Addressing ${matchedName}`}
        >
          {matchedName}
        </span>
      );
      lastIndex = match.index + matchedName.length;
    }

    if (lastIndex < text.length) {
      parts.push(text.substring(lastIndex));
    }

    return parts;
  };

  const handleCopyScript = () => {
    navigator.clipboard.writeText(script);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadTranscript = () => {
    const blob = new Blob([script], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dragon-dawwa-radio-script.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadEpisode = async () => {
    if (downloadProgress !== null) return;
    const speeches = dialogueItems
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.type === 'speech')
      .map(({ item, index }) => ({
        index,
        speaker: item.speaker,
        text: item.text.replace(/\[[^\]]+\]/g, '').trim(),
      }))
      .filter(item => item.text);
    if (!speeches.length) return;
    setVoiceError(null);
    setDownloadProgress(0);
    try {
      const clips: string[] = [];
      for (let i = 0; i < speeches.length; i += 1) {
        const line = speeches[i];
        let audio = audioCacheRef.current.get(line.index) ?? null;
        if (!audio && pendingFetchesRef.current.has(line.index)) {
          audio = await pendingFetchesRef.current.get(line.index)!;
        }
        if (!audio) {
          const targetVoice = personasConfig[line.speaker]?.geminiVoice;
          const response = await fetch('/api/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: line.text, speaker: line.speaker, voiceName: targetVoice, lang: language }),
          });
          const bytes = await readResponseBytes(response, (loaded, total) => {
            const fraction = total > 0 ? Math.min(1, loaded / total) : 0;
            setDownloadProgress(Math.min(99, Math.round(((i + fraction) / speeches.length) * 100)));
          });
          const payload = JSON.parse(new TextDecoder().decode(bytes)) as { audioBase64?: string; error?: string };
          if (!response.ok) throw new Error(payload.error || `Gemini voice request failed (${response.status}).`);
          if (!payload.audioBase64) throw new Error('Gemini returned no audio.');
          audio = payload.audioBase64;
          audioCacheRef.current.set(line.index, audio);
          onClipRef.current?.(line.index, audio);
        }
        clips.push(audio);
        setDownloadProgress(Math.min(99, Math.round(((i + 1) / speeches.length) * 100)));
      }
      const wav = decodeBase64(concatWavBase64(clips));
      setDownloadProgress(100);
      downloadBytes(wav, 'dragon-dawwa-episode.wav', 'audio/wav');
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : 'The episode audio could not be downloaded.');
    } finally {
      setDownloadProgress(null);
    }
  };

  const handleTestFx = (fx: StudioFxType) => {
    audioStudio.playFx(fx);
  };

  return (
    <div className="space-y-6">
      
      {voiceError && <div role="alert" className="rounded-xl border border-amber-500 p-4 text-amber-200">{voiceError}</div>}
      {!useGeminiVoice && (
        <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
          Live spoken audio is not available on this server. You can still read the conversation.
        </p>
      )}
      {/* Radio Studio Master Control Console */}
      <div className="bg-[var(--surface-panel)] border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl relative overflow-hidden backdrop-blur-xl">
        <div className="absolute top-0 right-0 w-96 h-96 bg-amber-500/5 rounded-full blur-3xl pointer-events-none" />

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 pb-6 border-b border-slate-800/80 relative z-10">
          
          {/* Studio Broadcast Header */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                style={{ backgroundColor: '#991B1B', color: '#FFFFFF' }}
                className="inline-flex items-center gap-2 rounded-full border border-red-800 bg-[#991B1B] px-3 py-1 font-mono text-xs font-bold text-[#FFFFFF] shadow-sm"
              >
                <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-300"></span>
                <span style={{ color: '#FFFFFF' }}>LIVE BROADCAST</span>
              </span>

              <span
                style={{ backgroundColor: '#073C30', color: '#F5EEDC' }}
                className="rounded-lg border border-[#073C30] bg-[#073C30] px-2.5 py-1 font-mono text-xs font-semibold text-[#F5EEDC]"
              >
                Prime Dragon Audio Labs • Studio A
              </span>

              <span
                style={{ backgroundColor: '#E8F2EC', color: '#073C30' }}
                className="flex items-center gap-1.5 rounded-lg border border-[#073C30]/25 bg-[#E8F2EC] px-2.5 py-1 font-mono text-xs font-bold text-[#073C30] shadow-2xs"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#073C30]" />
                <span style={{ color: '#073C30' }}>Gemini Multilingual Voice Model (3.8 Flash TTS)</span>
              </span>
            </div>

            <h3 className="text-2xl sm:text-3xl font-extrabold text-white flex items-center gap-3">
              <Radio className="w-7 h-7 text-amber-400" />
              <span>Dragon Dawwa Live: Roundtable Studio</span>
            </h3>

            <p className="text-xs sm:text-sm text-slate-200 font-medium max-w-3xl leading-relaxed">
              Multi-person studio roundtable debate with Host Brother Feroz and all 5 specialist scholarly agents examining prophetic transmission across Kutub al-Sittah.
            </p>
          </div>

          {/* Toggle between Studio Broadcast & Dossier Text */}
          <div className="flex items-center gap-1.5 bg-slate-900/90 p-1.5 rounded-2xl border border-slate-800 self-start lg:self-center shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('podcast')}
              style={
                activeTab === 'podcast'
                  ? { backgroundColor: '#073C30', color: '#FFFFFF' }
                  : undefined
              }
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                activeTab === 'podcast'
                  ? 'bg-[#073C30] text-[#FFFFFF] border border-[#073C30] shadow-md'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Disc3 className={`w-4 h-4 ${isPlaying ? 'animate-spin text-amber-300' : ''}`} />
              <span style={activeTab === 'podcast' ? { color: '#FFFFFF' } : undefined}>Radio Studio Broadcast</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('report')}
              style={
                activeTab === 'report'
                  ? { backgroundColor: '#073C30', color: '#FFFFFF' }
                  : undefined
              }
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                activeTab === 'report'
                  ? 'bg-[#073C30] text-[#FFFFFF] border border-[#073C30] shadow-md'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <FileText className="w-4 h-4" />
              <span style={activeTab === 'report' ? { color: '#FFFFFF' } : undefined}>Technical Dossier</span>
            </button>
          </div>
        </div>

        {/* Studio Panelists Showcase */}
        {activeTab === 'podcast' && (
          <div className="pt-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-300">
              <span className="font-bold uppercase tracking-wider text-white flex items-center gap-1.5">
                <Mic className="w-3.5 h-3.5 text-amber-400" />
                Gemini Voice Cast (Puck, Fenrir, Kore, Orus, Zephyr)
              </span>

              {/* Realtime Waveform Visualizer */}
              <div className="flex items-center gap-2 bg-slate-950 px-3 py-1.5 rounded-xl border border-slate-700">
                <Activity className="w-3.5 h-3.5 text-amber-400" />
                <span className="text-[11px] font-mono font-semibold text-slate-200">Audio Stream:</span>
                <canvas 
                  ref={canvasRef} 
                  width={140} 
                  height={20} 
                  className="rounded"
                />
              </div>
            </div>

            {/* Panelists Microphone Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
              {([
                'Host', 
                'Dr. Tariq al-Mansoor', 
                'Dr. Layla al-Kasimi', 
                'Shaykh Imran al-Hasani', 
                'Dr. Zainab al-Mubarak', 
                'Shaykh Yusuf al-Azhari',
                'Dr. Amina al-Kindi',
                'Shaykh Farhan al-Rashed',
              ] as PersonaId[]).map((pId) => {
                const p = personasConfig[pId];
                const isCurrentSpeaker = currentItemIndex >= 0 && dialogueItems[currentItemIndex]?.speaker === pId;
                const isTestingThisVoice = testingPersonaVoice === pId;

                return (
                  <div
                    key={pId}
                    className={`p-3 rounded-2xl border text-center transition-all flex flex-col justify-between ${
                      p.isAnchor
                        ? isCurrentSpeaker
                          ? `${p.bg} border-amber-500 ring-2 ring-amber-500/80 scale-105 shadow-2xl`
                          : 'bg-slate-900 border-amber-500/60 hover:border-amber-500 shadow-sm'
                        : isCurrentSpeaker
                        ? `${p.bg} ${p.border} ring-2 ring-amber-500/60 scale-105 shadow-xl`
                        : 'bg-slate-900 border-slate-700 hover:border-slate-600 shadow-2xs'
                    }`}
                  >
                    <div>
                      {p.isAnchor && (
                        <div className="mb-1">
                          <span
                            style={{ backgroundColor: '#FEF3C7', color: '#78350F' }}
                            className="text-[9px] font-mono font-black uppercase px-2 py-0.5 rounded-full bg-amber-100 text-[#78350F] border border-amber-400 tracking-wider shadow-2xs"
                          >
                            🎙️ Anchor
                          </span>
                        </div>
                      )}
                      <div className="w-9 h-9 rounded-full mx-auto flex items-center justify-center font-bold text-xs mb-1.5 bg-slate-950 border border-slate-700 shadow-sm">
                        <span className={p.color}>{p.avatar}</span>
                      </div>
                      <div className="text-xs font-bold text-white truncate">{p.name.split('(')[0].trim()}</div>
                      <div className="text-[10px] font-semibold text-slate-200 truncate mt-0.5">{p.role.split('(')[0].trim()}</div>
                      
                      {pId === 'Shaykh Imran al-Hasani' ? (
                        <div className="mt-1.5 space-y-0.5">
                          <label
                            style={{ color: '#073C30' }}
                            className="text-[10px] font-mono font-bold text-[#073C30] block text-left px-0.5"
                          >
                            Voice:
                          </label>
                          <select
                            value={imranVoice}
                            onChange={(e) => handleImranVoiceChange(e.target.value)}
                            style={{ backgroundColor: '#E8F2EC', color: '#073C30' }}
                            className="w-full text-[10px] font-mono font-bold bg-[#E8F2EC] text-[#073C30] py-1 px-1.5 rounded-lg border border-[#073C30]/35 hover:border-[#073C30] focus:outline-none focus:ring-1 focus:ring-[#073C30] cursor-pointer shadow-2xs"
                            title="Switch Shaykh Imran al-Hasani's voice profile"
                          >
                            <option value="Orus">✨ Orus (Orator)</option>
                            <option value="Fenrir">✨ Fenrir (Jurist)</option>
                            <option value="Puck">✨ Puck (Baritone)</option>
                            <option value="Aoede">✨ Aoede (Academic)</option>
                            <option value="Charon">✨ Charon (Critic)</option>
                          </select>
                        </div>
                      ) : (
                        <div
                          style={{ backgroundColor: '#F4EFE4', color: '#073C30' }}
                          className="text-[10px] text-[#073C30] font-mono font-bold truncate mt-1.5 bg-[#F4EFE4] py-0.5 px-1.5 rounded-lg border border-[#D4AF37]/70"
                        >
                          ✨ {p.geminiVoice}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleTestPersonaVoice(pId)}
                      disabled={isTestingThisVoice}
                      style={{ backgroundColor: '#073C30', color: '#FFFFFF' }}
                      className="mt-2.5 py-1.5 px-2 rounded-lg bg-[#073C30] hover:bg-[#0A2E23] text-[10px] font-mono font-semibold text-[#FFFFFF] border border-[#073C30] flex items-center justify-center gap-1 transition-all cursor-pointer shadow-2xs"
                      title={`Preview voice of ${p.name}`}
                    >
                      {isTestingThisVoice ? (
                        <>
                          <Loader2 className="w-3 h-3 animate-spin text-[#E5C158]" />
                          <span style={{ color: '#FFFFFF' }}>Speaking...</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-3 h-3 text-[#E5C158]" />
                          <span style={{ color: '#FFFFFF' }}>Hear Voice</span>
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Master Playback & Mixing Controls Bar */}
            <div className="mt-4 p-4 rounded-2xl bg-[var(--surface-raised)] border border-slate-700 flex flex-wrap items-center justify-between gap-4 shadow-md">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  data-testid="podcast-primary-action"
                  onClick={handleTogglePlay}
                  style={{ backgroundColor: '#073C30', color: '#FFFFFF' }}
                  className="px-5 py-2.5 rounded-xl bg-[#073C30] hover:bg-[#0A2E23] text-[#FFFFFF] font-extrabold text-xs flex items-center gap-2 shadow-md border border-[#D4AF37]/40 transition-all cursor-pointer"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="w-4 h-4 fill-current text-[#E5C158]" />
                      <span style={{ color: '#FFFFFF' }}>Pause</span>
                    </>
                  ) : currentItemIndex >= 0 ? (
                    <>
                      <Play className="w-4 h-4 fill-current text-[#E5C158]" />
                      <span style={{ color: '#FFFFFF' }}>Resume</span>
                    </>
                  ) : audioReady || Object.keys(savedClips ?? {}).length > 0 ? (
                    <>
                      <Play className="w-4 h-4 fill-current text-[#E5C158]" />
                      <span style={{ color: '#FFFFFF' }}>Play</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 fill-current text-[#E5C158]" />
                      <span style={{ color: '#FFFFFF' }}>Generate Podcast</span>
                    </>
                  )}
                </button>

                {/* Skip to First Dialogue / Next Line */}
                <button
                  type="button"
                  onClick={handlePrevLine}
                  disabled={currentItemIndex <= 0}
                  className="p-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed text-slate-100 transition-colors border border-slate-700 cursor-pointer"
                  title="Previous Line (⏮)"
                >
                  <SkipBack className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={handleNextLine}
                  disabled={currentItemIndex >= dialogueItems.length - 1}
                  className="p-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed text-slate-100 transition-colors border border-slate-700 cursor-pointer"
                  title="Skip to Next Line / Scholar (⏭)"
                >
                  <SkipForward className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={handleReset}
                  className="p-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-100 transition-colors border border-slate-700 cursor-pointer"
                  title="Restart Broadcast from Beginning"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>

                {/* Gemini Neural Voice Toggle */}
                <button
                  type="button"
                  disabled
                  style={{ backgroundColor: '#E8F2EC', color: '#073C30' }}
                  className="px-3 py-1.5 rounded-xl text-xs font-mono font-bold border border-[#073C30]/35 bg-[#E8F2EC] text-[#073C30] flex items-center gap-1.5 shadow-2xs"
                  title="Gemini voice only"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#073C30]" />
                  <span style={{ color: '#073C30' }}>Voice: Gemini</span>
                </button>

                {/* Sound FX Toggle */}
                <button
                  type="button"
                  onClick={() => setSoundFxEnabled(!soundFxEnabled)}
                  style={{
                    backgroundColor: soundFxEnabled ? '#FEF3C7' : '#F4EFE4',
                    color: soundFxEnabled ? '#78350F' : '#3F524A',
                  }}
                  className="px-3 py-1.5 rounded-xl text-xs font-mono font-bold border border-amber-500/50 flex items-center gap-1.5 transition-colors cursor-pointer"
                  title="Toggle Procedural Audio Cues"
                >
                  <Music className="w-3.5 h-3.5" />
                  <span>Audio Cues: {soundFxEnabled ? 'ON' : 'OFF'}</span>
                </button>

                {/* Speed Toggle */}
                <div className="flex items-center gap-1.5 bg-slate-950 px-3 py-1.5 rounded-xl border border-slate-700 text-xs font-mono font-semibold text-slate-200">
                  <span>Speed:</span>
                  <button
                    type="button"
                    onClick={() => setSpeechRate(speechRate === 1.0 ? 1.25 : speechRate === 1.25 ? 0.9 : 1.0)}
                    className="text-amber-300 font-bold hover:underline"
                  >
                    {speechRate}x
                  </button>
                </div>
              </div>

              {/* Status and Action Buttons */}
              <div className="flex flex-wrap items-center gap-2.5">
                {isSynthesizing && (
                  <div className="flex items-center gap-1.5 text-xs text-emerald-300 font-mono font-bold animate-pulse">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{useGeminiVoice ? 'Gemini audio streaming…' : 'Speaking…'}</span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleCopyScript}
                  className="px-3.5 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-100 text-xs font-semibold border border-slate-700 flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="text-emerald-300">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Script</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleDownloadTranscript}
                  className="px-3.5 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-100 text-xs font-semibold border border-slate-700 flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                  title="Download Raw Dialogue Text"
                >
                  <Download className="w-3.5 h-3.5 text-cyan-300" />
                  <span>Download .TXT</span>
                </button>

                <button
                  type="button"
                  data-testid="download-episode-wav"
                  onClick={() => void handleDownloadEpisode()}
                  disabled={downloadProgress !== null}
                  className="px-3.5 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 disabled:opacity-60 text-slate-100 text-xs font-semibold border border-slate-700 flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                  title="Download the full episode as one WAV file"
                >
                  {downloadProgress !== null ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300" />
                  ) : (
                    <Download className="w-3.5 h-3.5 text-amber-300" />
                  )}
                  <span>Download .WAV</span>
                </button>

                <button
                  type="button"
                  data-testid="share-podcast-to-wall-btn"
                  onClick={() => void handlePublishPodcastToWall()}
                  style={{ backgroundColor: '#073C30', color: '#FFFFFF' }}
                  className="px-3.5 py-2 rounded-xl bg-[#073C30] hover:bg-[#0A2E23] text-[#FFFFFF] text-xs font-semibold border border-[#D4AF37]/50 flex items-center gap-1.5 transition-all cursor-pointer shadow-sm"
                  title="Publish this Roundtable Podcast directly to the Community Faith Wall"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#E5C158]" />
                  <span style={{ color: '#FFFFFF' }}>
                    {wallPosted ? 'Published to Faith Wall ✓' : 'Share Podcast to Faith Wall'}
                  </span>
                </button>

                {onShare && (
                  <button
                    type="button"
                    onClick={onShare}
                    style={{ backgroundColor: '#073C30', color: '#FFFFFF' }}
                    className="px-3.5 py-2 rounded-xl bg-[#073C30] hover:bg-[#0A2E23] text-[#FFFFFF] text-xs font-semibold border border-[#D4AF37]/50 flex items-center gap-1.5 transition-all cursor-pointer shadow-sm"
                    title="Share episode and script via Web Share API"
                  >
                    <Share2 className="w-3.5 h-3.5 text-[#E5C158]" />
                    <span style={{ color: '#FFFFFF' }}>Share Episode</span>
                  </button>
                )}
              </div>
              {downloadProgress !== null && (
                <div className="basis-full" data-testid="episode-wav-progress">
                  <div className="mb-1 flex items-center justify-between text-[11px] font-mono font-bold text-amber-300">
                    <span>Preparing .WAV</span>
                    <span>{downloadProgress}%</span>
                  </div>
                  <div
                    className="h-2 overflow-hidden rounded-full bg-slate-800"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={downloadProgress}
                    aria-label="Episode download"
                  >
                    <div className="h-full bg-amber-400" style={{ width: `${downloadProgress}%` }} />
                  </div>
                </div>
              )}
            </div>

            {/* Procedural Sound FX Soundboard Preview */}
            <div className="pt-2 flex flex-wrap items-center gap-2 text-xs">
              <span className="text-[11px] font-mono font-bold text-slate-200 uppercase tracking-wider flex items-center gap-1">
                <Sliders className="w-3 h-3 text-amber-400" />
                Studio Soundboard FX Test:
              </span>
              <button
                type="button"
                onClick={() => handleTestFx('intro_music')}
                className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-[11px] font-mono font-semibold text-slate-100 flex items-center gap-1 cursor-pointer shadow-2xs"
              >
                <Music className="w-3.5 h-3.5 text-amber-400" /> Intro Theme
              </button>
              <button
                type="button"
                onClick={() => handleTestFx('soft_chime')}
                className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-[11px] font-mono font-semibold text-slate-100 flex items-center gap-1 cursor-pointer shadow-2xs"
              >
                <Bell className="w-3.5 h-3.5 text-emerald-400" /> Bell Chime
              </button>
              <button
                type="button"
                onClick={() => handleTestFx('dramatic_drum')}
                className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-[11px] font-mono font-semibold text-slate-100 flex items-center gap-1 cursor-pointer shadow-2xs"
              >
                <Disc3 className="w-3.5 h-3.5 text-rose-400" /> Sub Drum Thud
              </button>
              <button
                type="button"
                onClick={() => handleTestFx('paper_rustle')}
                className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-[11px] font-mono font-semibold text-slate-100 flex items-center gap-1 cursor-pointer shadow-2xs"
              >
                <Layers className="w-3.5 h-3.5 text-cyan-400" /> Paper Rustle
              </button>
              <button
                type="button"
                onClick={() => handleTestFx('outro_music')}
                className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-[11px] font-mono font-semibold text-slate-100 flex items-center gap-1 cursor-pointer shadow-2xs"
              >
                <Music className="w-3.5 h-3.5 text-purple-400" /> Outro Theme
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Main Broadcast Dialogue Stream */}
      {activeTab === 'podcast' ? (
        <div ref={containerRef} className="space-y-4">
          {dialogueChapters.length > 0 && (
            <div
              data-testid="roundtable-chapter-pills"
              className="flex flex-wrap gap-2"
              role="group"
              aria-label="Roundtable chapters"
            >
              {dialogueChapters.map(chip => (
                <button
                  key={`${chip.title}-${chip.index}`}
                  type="button"
                  data-testid={`roundtable-chapter-${chip.index}`}
                  onClick={() => {
                    handlePlayFromLine(chip.index);
                    document
                      .getElementById(`dialogue-item-${chip.index}`)
                      ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                  }}
                  style={{
                    backgroundColor: '#F4ECD8',
                    color: '#064936',
                    borderColor: '#C9A14E',
                  }}
                  className="max-w-full break-words rounded-full border px-3 py-1 text-left text-xs font-bold leading-snug cursor-pointer"
                >
                  {chip.title}
                </button>
              ))}
            </div>
          )}
          {dialogueItems.map((item, idx) => {
            const isCurrent = currentItemIndex === idx;

            // Render Audio Cue Block
            if (item.type === 'cue') {
              return (
                <div
                  id={`dialogue-item-${idx}`}
                  key={idx}
                  className={`my-3 p-3.5 rounded-2xl border text-center transition-all ${
                    isCurrent
                      ? 'bg-amber-950/90 border-amber-500 shadow-lg scale-[1.01]'
                      : 'bg-[var(--surface-raised)] border-dashed border-amber-500/50 hover:border-amber-500'
                  }`}
                >
                  <div className="inline-flex items-center gap-2 text-xs font-mono font-bold text-amber-200 tracking-wider uppercase">
                    <Music className={`w-3.5 h-3.5 text-amber-400 ${isCurrent ? 'animate-bounce' : ''}`} />
                    <span>{item.cueDetail || item.text}</span>
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    {isCurrent && idx + 1 < dialogueItems.length && (
                      <button
                        type="button"
                        onClick={() => handlePlayFromLine(idx + 1)}
                        className="ml-2.5 px-2.5 py-0.5 rounded-lg bg-amber-400 text-[var(--on-gold)] font-bold text-[10px] hover:bg-amber-300 transition-all cursor-pointer shadow-md shadow-amber-400/20"
                      >
                        Skip to Speech ⏭
                      </button>
                    )}
                  </div>
                </div>
              );
            }

            // Hide empty speaker-label turns (blank duplicate headers) without
            // removing them from dialogueItems — preserves saved audioCache indices.
            if (!item.text.trim()) {
              return <div id={`dialogue-item-${idx}`} key={idx} className="hidden" aria-hidden />;
            }

            // Render Dialogue Block
            const pMeta = personasConfig[item.speaker];

            return (
              <div
                id={`dialogue-item-${idx}`}
                key={idx}
                className={`p-5 rounded-2xl border transition-all duration-300 ${
                  isCurrent
                    ? `${pMeta.bg} ${pMeta.border} shadow-2xl scale-[1.01] ring-2 ring-amber-400/50`
                    : 'bg-[var(--surface-panel)] border-slate-800 hover:border-slate-700 shadow-2xs'
                }`}
              >
                <div className="flex items-start gap-4">
                  {/* Persona Avatar */}
                  <div
                    className={`w-11 h-11 rounded-2xl flex items-center justify-center font-bold text-sm shrink-0 border shadow-sm ${
                      pMeta.bg
                    } ${pMeta.border} ${pMeta.color} ${pMeta.isAnchor ? 'ring-1 ring-amber-400/50' : ''}`}
                  >
                    {pMeta.avatar}
                  </div>

                  {/* Speech Body */}
                  <div className="space-y-2 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`text-xs font-extrabold uppercase tracking-wider ${pMeta.color}`}>
                          {item.speakerName}
                        </span>

                        {pMeta.isAnchor ? (
                          <span
                            style={{ backgroundColor: '#FEF3C7', color: '#78350F' }}
                            className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-amber-100 text-[#78350F] border border-amber-400 flex items-center gap-1 shadow-2xs"
                          >
                            <Radio className="w-2.5 h-2.5 text-amber-700" /> Executive Anchor
                          </span>
                        ) : (
                          <span className="text-[10px] font-semibold text-slate-300 font-mono hidden sm:inline">
                            ({pMeta.role})
                          </span>
                        )}

                        {item.addressedTo && (
                          <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-slate-900 text-slate-200 border border-slate-700 flex items-center gap-1 shadow-2xs">
                            <Mic className="w-2.5 h-2.5 text-amber-400" /> Addressing: <span className="font-bold text-amber-200">{item.addressedTo}</span>
                          </span>
                        )}

                        <span
                          style={{ backgroundColor: '#F4EFE4', color: '#073C30' }}
                          className="text-[10px] text-[#073C30] font-mono font-bold bg-[#F4EFE4] px-2 py-0.5 rounded-md border border-[#D4AF37]/70"
                        >
                          ✨ {pMeta.geminiVoice}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {isCurrent && (
                          <span
                            style={{ backgroundColor: '#991B1B', color: '#FFFFFF' }}
                            className="text-[10px] font-mono px-2.5 py-0.5 rounded-full border border-red-800 bg-[#991B1B] text-[#FFFFFF] flex items-center gap-1.5 animate-pulse font-bold shadow-sm"
                          >
                            <Volume2 className="w-3 h-3 text-amber-300" />
                            <span style={{ color: '#FFFFFF' }}>{pMeta.isAnchor ? 'ANCHOR ON AIR' : 'ON MIC'}</span>
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => handlePlayFromLine(idx)}
                          style={{ backgroundColor: '#073C30', color: '#FFFFFF' }}
                          className="px-2.5 py-1 rounded-lg text-[10px] font-mono font-semibold flex items-center gap-1 border border-[#073C30] bg-[#073C30] text-[#FFFFFF] hover:bg-[#0A2E23] transition-all cursor-pointer shadow-2xs"
                          title="Play speech from this line"
                        >
                          <Play className="w-2.5 h-2.5 fill-current text-[#E5C158]" />
                          <span style={{ color: '#FFFFFF' }}>{isCurrent ? 'Playing' : 'Play Line'}</span>
                        </button>
                      </div>
                    </div>

                    <p className="text-sm sm:text-base text-slate-100 font-medium leading-relaxed font-sans">
                      {renderDialogueTextWithHighlights(item.text)}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Technical Dossier Render */
        <div className="bg-[var(--surface-panel)] border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xl space-y-6">
          <div className="border-b border-slate-800 pb-4 flex items-center justify-between">
            <h4 className="text-lg font-bold text-white flex items-center gap-2">
              <FileText className="w-5 h-5 text-emerald-400" />
              Technical Executive Authentication Report
            </h4>
            <span className="text-xs font-mono text-emerald-400 bg-emerald-950 px-2.5 py-1 rounded-md border border-emerald-800">
              Verified Dossier
            </span>
          </div>

          <div className="prose prose-invert max-w-none space-y-4 text-slate-300 text-sm leading-relaxed">
            {executiveReport.split('\n\n').map((paragraph, idx) => {
              if (paragraph.startsWith('# ')) {
                return (
                  <h2 key={idx} className="text-2xl font-bold text-white border-b border-slate-800 pb-2">
                    {paragraph.replace(/^#\s*/, '')}
                  </h2>
                );
              }
              if (paragraph.startsWith('## ')) {
                return (
                  <h3 key={idx} className="text-lg font-bold text-amber-300 pt-3">
                    {paragraph.replace(/^##\s*/, '')}
                  </h3>
                );
              }
              if (paragraph.startsWith('### ')) {
                return (
                  <h4 key={idx} className="text-base font-bold text-emerald-300 pt-2">
                    {paragraph.replace(/^###\s*/, '')}
                  </h4>
                );
              }
              return (
                <p key={idx} className="text-slate-200 leading-relaxed">
                  {paragraph}
                </p>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
