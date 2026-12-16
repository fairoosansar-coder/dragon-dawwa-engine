import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { SevenAgentLiveStudioStage } from '../src/components/research/SevenAgentLiveStudioStage.tsx';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

const frame = read('src/components/shell/Frame.tsx');
const widgets = read('src/components/shell/widgets.tsx');
const css = read('src/index.css');
const manuscriptCss = read('src/manuscript.css');
const html = read('index.html');
const wallFeed = read('src/components/wall/WallFeed.tsx');
const seeker = read('src/components/SeekerAuthModal.tsx');
const profileSettings = read('src/components/ProfileSettingsPanel.tsx');
const comparativeStage = read('src/components/research/ComparativeLiveStudioStage.tsx');
const researchBoard = read('src/components/research/SevenAgentResearchBoard.tsx');

describe('phone-friendly UI shell', () => {
  it('enables viewport-fit=cover on the knowledge-faith entrypoint only', () => {
    assert.match(html, /viewport-fit=cover/);
    const rootHtml = readFileSync(path.join(root, '..', 'index.html'), 'utf8');
    assert.equal(rootHtml.includes('viewport-fit=cover'), false);
  });

  it('defines phone breakpoints, touch mins, and safe-area chrome helpers', () => {
    assert.match(css, /--kf-touch-min:\s*44px/);
    assert.match(css, /--kf-safe-top:\s*env\(safe-area-inset-top/);
    assert.match(css, /--kf-safe-bottom:\s*env\(safe-area-inset-bottom/);
    assert.match(css, /@media \(max-width: 429px\)/);
    assert.match(css, /@media \(max-width: 767px\)/);
    // Touch min only on phones so sm: compact desktop sizes still win.
    assert.match(
      css,
      /@media \(max-width: 767px\) \{\s*\.kf-touch-target \{\s*min-height: var\(--kf-touch-min\);/,
    );
    assert.match(css, /\[data-top-header-bar\][\s\S]{0,220}?@media \(min-width: 640px\)/);
    assert.match(css, /\[data-mini-player-shell\]/);
    assert.match(css, /\[data-bottom-primary-nav\]/);
    assert.match(css, /\.kf-script-wrap/);
    assert.match(css, /\[lang='ar'\]/);
    assert.match(css, /\[lang='ta'\]/);
    assert.match(css, /\[lang='si'\]/);
  });

  it('keeps the desktop 3-column centered workspace on wide screens', () => {
    assert.match(frame, /max-w-\[1440px\]/);
    assert.match(frame, /data-left-social-rail/);
    assert.match(frame, /hidden[\s\S]*lg:flex/);
    assert.match(wallFeed, /xl:grid-cols-\[minmax\(0,680px\)_320px\]/);
    assert.match(wallFeed, /data-faith-wall-right-rail/);
  });

  it('collapses Faith Wall side widgets under the feed on narrow screens (not display:none-only)', () => {
    assert.match(wallFeed, /data-faith-wall-right-rail/);
    assert.match(
      wallFeed,
      /data-faith-wall-right-rail[\s\S]{0,120}?className="space-y-4 lg:sticky lg:top-\[70px\]"/,
    );
    assert.equal(/data-faith-wall-right-rail[\s\S]{0,80}?hidden[\s\S]{0,40}?lg:block/.test(wallFeed), false);
  });

  it('gives the fixed 5-link bottom dock full phone width without a squeezed footer settings button', () => {
    assert.match(frame, /data-bottom-primary-nav/);
    assert.match(frame, /grid-cols-5/);
    assert.match(frame, /data-dock-nav=\{item\.id\}/);
    assert.equal(frame.includes('mobile-footer-settings-btn'), false);
    assert.match(frame, /data-testid="display-settings-btn"/);
    assert.match(frame, /data-mobile-footer-settings-sheet/);
  });

  it('keeps Language / Theme / Font Size in Profile Settings (no header lang switcher)', () => {
    assert.equal(frame.includes('research-desk-lang-switcher'), false);
    assert.equal(frame.includes('data-lang-chip'), false);
    assert.match(profileSettings, /data-settings-language-picker/);
    assert.match(profileSettings, /data-settings-theme-picker/);
    assert.match(profileSettings, /data-settings-fontsize-picker/);
    assert.match(seeker, /data-profile-settings-popover/);
    assert.match(frame, /ProfileSettingsPanel compact/);
  });

  it('drops the authenticated ReadingNav desk cluster so header stays context-only on phones', () => {
    // Public entrance still uses ReadingNav; signed-in Frame no longer mounts a second desk cluster.
    assert.equal((frame.match(/<ReadingNav/g) || []).length, 1);
    assert.match(frame, /<ReadingNav path="hub" signed=\{false\}/);
    assert.equal(/data-top-header-bar[\s\S]*<ReadingNav/.test(frame), false);
    assert.match(frame, /DeskHeaderTabs/);
    assert.match(widgets, /Context-only desk tabs/);
  });

  it('sizes header / dock / account / mini-player controls for ~44px touch targets', () => {
    assert.match(frame, /data-testid="header-notification-bell"/);
    assert.match(frame, /h-11 w-11 items-center justify-center rounded-full border border-stone-300\/90/);
    assert.match(frame, /data-testid="display-settings-btn"/);
    assert.match(frame, /kf-touch-target inline-flex min-h-11 items-center gap-1/);
    assert.match(seeker, /data-header-account-pill/);
    assert.match(seeker, /kf-touch-target inline-flex min-h-11 shrink-0 items-center gap-1\.5/);
    assert.match(widgets, /data-mini-player-shell/);
    assert.match(widgets, /data-testid="mini-player-close-btn"/);
    assert.match(
      widgets,
      /kf-touch-target inline-flex h-11 w-11 items-center justify-center rounded-full border border-white\/15/,
    );
    assert.match(widgets, /inline-flex min-h-11 shrink-0 whitespace-nowrap items-center rounded-full/);
    assert.match(profileSettings, /flex min-h-11 flex-col items-center justify-center rounded-xl border/);
    assert.match(profileSettings, /flex h-11 items-center justify-center rounded-xl border/);
  });

  it('makes Research Studio orb stages fit phone grids without horizontal overflow', () => {
    const markup = renderToStaticMarkup(createElement(SevenAgentLiveStudioStage, {
      lang: 'en', turns: [], activeTurnIndex: -1, playing: false,
    }));
    const grid = JSDOM.fragment(markup).querySelector('[data-testid="seven-agent-orb-grid"]');
    assert.ok(grid);
    assert.ok(grid.classList.contains('grid-cols-4'));
    assert.ok(grid.classList.contains('lg:grid-cols-8'));
    assert.equal(grid.children.length, 8);
    for (const seat of grid.children) {
      assert.ok(seat.classList.contains('min-w-0'));
      assert.ok(seat.querySelector('.aspect-square.w-full'));
    }
    assert.match(comparativeStage, /data-testid="studio-voice-orbs"/);
    assert.match(comparativeStage, /grid-cols-2 gap-3 sm:mt-6 sm:grid-cols-4/);
    assert.match(comparativeStage, /aspect-square w-full max-w-\[6\.5rem\]/);
    assert.match(researchBoard, /seven-agent-tts-progress/);
    assert.match(researchBoard, /aria-label="Previous line"/);
    assert.match(
      researchBoard,
      /kf-touch-target inline-flex h-11 w-11 items-center justify-center rounded-lg border border-amber-400/,
    );
  });

  it('keeps profile settings popover scrollable above the phone dock', () => {
    assert.match(seeker, /data-profile-settings-popover/);
    assert.match(seeker, /overflow-y-auto/);
    assert.match(seeker, /max-h-\[min\(70dvh/);
    assert.match(css, /\[data-profile-settings-popover\]/);
    assert.match(css, /\.ms-public-header/);
    assert.match(css, /\[data-workspace-container\]/);
    // manuscript.css loads after index.css — base header padding must keep safe-area (not a shorthand that zeros top).
    assert.match(
      manuscriptCss,
      /\.ms-public-header\{[^}]*padding-top:max\(0px,env\(safe-area-inset-top/,
    );
    assert.equal(/\.ms-public-header\{[^}]*padding:0 clamp/.test(manuscriptCss), false);
  });

  it('scrolls login / profile drawers safely on short phone viewports', () => {
    assert.match(seeker, /data-seeker-auth-modal/);
    assert.match(seeker, /overflow-y-auto bg-\[#FAF7F0\]\/90/);
    assert.match(css, /\[data-seeker-auth-modal\]/);
    assert.match(css, /\[data-mobile-footer-settings-sheet\]/);
    assert.match(seeker, /data-auth-tab="signin"/);
    assert.match(seeker, /min-h-11 rounded-lg py-2 text-xs font-semibold transition cursor-pointer/);
  });
});
