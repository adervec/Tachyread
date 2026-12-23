import { useRef, useState } from 'react';
import FaceSVG from '../components/FaceSVG.jsx';
import { FACE_STYLES } from '../engine/faceExpression.js';
import { avatarOn, avatarFace } from '../features/avatarMood.js';
import { useApp } from '../state/AppContext.jsx';
import { SECTION_BAR_MODES } from '../features/sectionBars.js';
import { DOCK_MINI_ITEMS, dockMiniShow } from '../features/dockMini.js';
import Dialog from './Dialog.jsx';
import { resetGlobalToDefaults, appProfileSettings } from '../state/settings.js';
import { FOCUS_WIDGET_LABEL, focusPanelList, reorderPanels } from '../features/focusWidgets.js';
import ProfilesBar from '../components/ProfilesBar.jsx';
import DeviceInfo from '../components/DeviceInfo.jsx';
import { LANGUAGES } from '../state/languages.js';
import { ANTHROPIC_MODELS } from '../features/anthropic.js';
import { TRANSLATE_PROVIDERS, TARGET_LANGS, translateConfigured, translateText } from '../features/translateService.js';
import { t } from '../i18n.js';

// General application settings ONLY. Everything domain-specific lives on its own page under the
// Settings / Typing / Audio menus: Camera & Gestures, Comfort & Breaks, Font Manager (incl. the
// Google Fonts opt-in), Typing Settings, Audio Settings. Per-document options are in Tab Settings.
function Field({ label, children }) {
  return (
    <div className="field-row">
      <label>{label}</label>
      <div>{children}</div>
    </div>
  );
}

// Pick + drag-reorder which reading widgets show on the Focus-mode cover monitors. `list` is the
// folded [{id, on}] from focusPanelList; onChange gets the next list to persist. DnD mirrors TabBar.
function FocusPanelPicker({ list, onChange }) {
  const dragId = useRef(null);
  const [dropId, setDropId] = useState(null);
  return (
    <div className="focus-panel-picker">
      {list.map((e) => (
        <div
          key={e.id}
          className={`fpp-row${dropId === e.id ? ' drop-target' : ''}`}
          draggable
          onDragStart={(ev) => { dragId.current = e.id; ev.dataTransfer.effectAllowed = 'move'; }}
          onDragOver={(ev) => { if (dragId.current && dragId.current !== e.id) { ev.preventDefault(); setDropId(e.id); } }}
          onDragLeave={() => setDropId((d) => (d === e.id ? null : d))}
          onDrop={(ev) => { ev.preventDefault(); if (dragId.current && dragId.current !== e.id) onChange(reorderPanels(list, dragId.current, e.id)); dragId.current = null; setDropId(null); }}
          onDragEnd={() => { dragId.current = null; setDropId(null); }}
          title={t('Drag to reorder')}
        >
          <span className="fpp-grip" aria-hidden="true">⠿</span>
          <label className="inline-check">
            <input type="checkbox" checked={e.on} onChange={(ev) => onChange(list.map((x) => (x.id === e.id ? { ...x, on: ev.target.checked } : x)))} />
            {FOCUS_WIDGET_LABEL[e.id] || e.id}
          </label>
        </div>
      ))}
    </div>
  );
}

// Avatar face names are stored values; only their display is translated.
// i18n-keys: Man | Owl | Robot | Alien | Wizard | Cat | Baby | Skull | Panda | Frankenstein | Vampire | Viking | Clown | Bunny | Dragon | Ninja | Devil | Goblin | Pirate | Zombie | Pig | Bear | Fox | Mouse | Penguin | Astronaut | Unicorn | Santa | Knight | Witch | Frog | Lion | Koala | Tiger | Ghost | Elf | Chef | Cowboy | Professor | Grandma | Pumpkin | Snowman

export default function AppSettingsDialog({ global, onPatch, onClose }) {
  const [g, setG] = useState(global);
  // The avatar: one choice for every book. Until it is first made here (or with the Panels switch), the
  // open book's own old setting is what shows, so that is what this section starts from.
  const { activeTab } = useApp();
  const avOn = avatarOn(g, activeTab?.settings), avFace = avatarFace(g, activeTab?.settings);
  function patch(p) {
    setG({ ...g, ...p });
    onPatch(p);
  }

  // Live check of the translation setup: send one short phrase, show what comes back.
  const [trTest, setTrTest] = useState('');
  const [trBusy, setTrBusy] = useState(false);
  async function testTranslate() {
    setTrBusy(true); setTrTest(t('Translating “Hello, world”…'));
    try {
      const out = await translateText({ ...g, translateSource: g.language || 'en' }, 'Hello, world');
      setTrTest(`✓ “${out}”`);
    } catch (e) { setTrTest('✗ ' + (e?.message || e)); }
    setTrBusy(false);
  }

  function resetAll() {
    if (!window.confirm(
      t('Reset all application settings to their defaults?') + '\n\n' +
      t('Your documents, recent files, vocabulary, book groups, sync setup, calibration and your Default Tab Settings are kept — only app preferences (startup, guards, audio, etc.) are restored.')
    )) return;
    const next = resetGlobalToDefaults(g);
    setG(next);
    onPatch(next);
  }

  return (
    <Dialog
      title={t('Application Settings')}
      onClose={onClose}
      width={560}
      buttons={
        <>
          <button onClick={resetAll} title={t('Restore app preferences to defaults (your data is kept)')}>↺ {t('Reset to defaults')}</button>
          <button onClick={onClose}>{t('Close')}</button>
        </>
      }
    >
      <p className="settings-note">
        {t('General app-wide options, specific to this device.')}{' '}
        {t('Comfort & Breaks, Biometric Controls and the Font Manager have their own pages under Settings; typing and audio options live under Typing and Audio.')}{' '}
        {t('Per-document appearance is in Settings → Tab Settings (that one follows you).')}
      </p>

      <DeviceInfo />

      <ProfilesBar
        kind="app"
        profiles={g.settingsProfiles}
        onChange={(p) => patch({ settingsProfiles: p })}
        capture={() => appProfileSettings(g)}
        apply={(data) => { setG({ ...g, ...data }); onPatch(data); }}
      />
      <div className="dlg-cols">
      <div className="field-section">{t('Language')}</div>
      <Field label={t('Document language')}>
        <select
          value={g.language || 'en'}
          onChange={(e) => patch({ language: e.target.value })}
          title={t('Language of the documents you read — drives OCR, dictation & read-along speech recognition, and TTS voice matching.')}
        >
          {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
        </select>
      </Field>
      <p className="settings-note">
        {t('Used by Grab Text (OCR), Dictation, Follow my voice, and to pick a matching read-aloud voice.')}{' '}
        {t('The first Grab in a new language downloads its recognition data once.')}
      </p>

      <div className="field-section">{t('Reading helpers')}</div>
      <p className="settings-note">{t('Each is off until you switch it on. Two more are not switches: the People & terms pane is under View (key 9), and “Highlights” and “Hard words” are typing modes.')}</p>
      {[
        ['recapOnReturn', t('Recap when I come back'), t('After three or more days away from a book, pressing play first shows where you stopped and your notes on that section')],
        ['resumeStepBack', t('Step back when I resume'), t('After a break, start a sentence or more earlier: one after a few minutes, two after half an hour, four after a day')],
        ['previewPass', t('Preview a section first'), t('At the start of a section, show how each paragraph opens for 30 seconds, then start')],
        ['speakCheck', t('Speak, then check'), t('When you stop reading aloud, show the sentences that matched your voice least, to hear and try again')],
        ['continueLastMode', t('Continue the way I left it'), t('Trackyread’s Up-next button reopens a book reading, listening, typing or reading aloud, whichever you did last on this device')],
        ['renderAhead', t('Audio ready ahead'), t('While a book is open, make read-aloud audio to the end of the next section with the pocket-listening voice (Audio Settings). Heavy on a phone')],
      ].map(([k, label, note]) => (
        <Field key={k} label={label}>
          <label className="inline-check">
            <input type="checkbox" checked={!!g[k]} onChange={(e) => patch({ [k]: e.target.checked })} />
            {note}
          </label>
        </Field>
      ))}

      <div className="field-section">{t('Startup & mobile')}</div>
      <Field label={t('Start on the landing page')}>
        <label className="inline-check">
          <input
            type="checkbox"
            checked={g.startOnLanding !== false}
            onChange={(e) => patch({ startOnLanding: e.target.checked })}
          />
          {t('Launch with no tab open, so a document isn’t shown until you pick its tab')}
        </label>
      </Field>
      <Field label={t('Load tabs on demand (small screens)')}>
        <label className="inline-check">
          <input
            type="checkbox"
            checked={g.lazyTabsMobile !== false}
            onChange={(e) => patch({ lazyTabsMobile: e.target.checked })}
          />
          {t('On phones, don’t parse a restored document until its tab is opened (saves memory)')}
        </label>
      </Field>
      <Field label={t('Reduce blue light (bedtime)')}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <label className="inline-check">
            <input type="checkbox" checked={!!g.nightShift} onChange={(e) => patch({ nightShift: e.target.checked })} />
            {t('Warm the whole app to cut blue light for evening reading')}
          </label>
          {g.nightShift && (
            <>
              <input
                type="range" min={10} max={85} step={5}
                value={Math.round((g.nightShiftStrength ?? 0.4) * 100)}
                onChange={(e) => patch({ nightShiftStrength: Number(e.target.value) / 100 })}
                title={t('How warm — deeper cuts more blue')}
              />
              <span className="range-val">{Math.round((g.nightShiftStrength ?? 0.4) * 100)}%</span>
            </>
          )}
        </div>
      </Field>
      <Field label={t('Show performance meter')}>
        <label className="inline-check">
          <input
            type="checkbox"
            checked={g.showPerfMeter !== false}
            onChange={(e) => patch({ showPerfMeter: e.target.checked })}
          />
          {t('A small frame-rate / “working hard” readout in the status bar')}
        </label>
      </Field>
      <Field label={t('Show memory use')}>
        <label className="inline-check">
          <input type="checkbox" checked={g.showMemMeter !== false} onChange={(e) => patch({ showMemMeter: e.target.checked })} />
          {t('How much memory this tab’s scripts hold, in the status bar (Chrome and Edge only)')}
        </label>
      </Field>
      <Field label={t('App font & zoom')}>
        {/* Shared house picker (font.js): app font, "Allow pinch-zoom", the running build and About. */}
        <app-font-picker label="App font (menus, dialogs, tabs without their own font)"></app-font-picker>
      </Field>
      <Field label={t('Swipe gestures')}>
        <label className="inline-check">
          <input
            type="checkbox"
            checked={!!g.gestureControls}
            onChange={(e) => patch({ gestureControls: e.target.checked })}
          />
          {t('Horizontal swipe over the text steps lines (long swipe = paragraph)')}
        </label>
      </Field>
      <Field label={t('Auto-minimize controls while reading')}>
        <label className="inline-check">
          <input
            type="checkbox"
            checked={!!g.autoMinimizeControls}
            onChange={(e) => patch({ autoMinimizeControls: e.target.checked })}
          />
          {t('On phones, collapse the bottom controls during playback for more text room')}
        </label>
      </Field>
      <Field label={t('Shake for full screen')}>
        <label className="inline-check">
          <input
            type="checkbox"
            checked={!!g.shakeFullscreen}
            onChange={(e) => {
              patch({ shakeFullscreen: e.target.checked });
              // iOS needs a user-gesture permission grant for motion events — this click is one.
              if (e.target.checked && typeof DeviceMotionEvent !== 'undefined' && DeviceMotionEvent.requestPermission) {
                DeviceMotionEvent.requestPermission().catch(() => {});
              }
            }}
          />
          {t('On phones, a vigorous shake toggles full-screen reading (same as the ⛶ button)')}
        </label>
      </Field>
      <Field label={t('Multi-row tab strip')}>
        <label className="inline-check">
          <input
            type="checkbox"
            checked={!!g.tabBarMultiRow}
            onChange={(e) => patch({ tabBarMultiRow: e.target.checked })}
          />
          {t('Wrap open tabs onto multiple rows instead of squeezing them into one (also in a tab’s right-click menu)')}
        </label>
      </Field>
      <Field label={t('One tab row per queue')}>
        <label className="inline-check">
          <input type="checkbox" checked={!!g.tabRowsByQueue} onChange={(e) => patch({ tabRowsByQueue: e.target.checked })} />
          {t('On a desktop, give each reading queue its own row of open tabs, led by the queue’s name; tabs whose book is in no queue share the first row (also in a tab’s right-click menu)')}
        </label>
      </Field>

      <div className="field-section">🙂 {t('Avatars')}</div>
      <Field label={t('Show avatars')}>
        <input type="checkbox" checked={avOn} onChange={(e) => patch({ showAvatar: e.target.checked })} />
      </Field>
      {/* A row of its own width (av-row): the 42 faces need the whole column. Folded, and the open grid
          scrolls inside its own box, so it never becomes a long list. Picking a face turns the avatar on. */}
      <div className="field-row av-row">
        <label>{t('Avatar style')}</label>
        <details className="av-pick">
          <summary><FaceSVG faceStyle={avFace} wpm={260} size={44} /> {t(avFace)}</summary>
          <div className="av-grid">
            {FACE_STYLES.map((f) => (
              <button key={f} type="button" aria-pressed={f === avFace} className={f === avFace ? 'toggle-on' : ''} onClick={() => patch({ avatarFace: f, showAvatar: true })}>
                <FaceSVG faceStyle={f} wpm={260} size={44} />
                <span>{t(f)}</span>
              </button>
            ))}
          </div>
        </details>
      </div>

      <div className="field-section">{t('Focus mode panels')}</div>
      <Field label={t('Show widgets on other monitors')}>
        <label className="inline-check">
          <input type="checkbox" checked={!!g.focusShowWidgets} onChange={(e) => patch({ focusShowWidgets: e.target.checked })} />
          {t('In Focus mode, fill the blacked-out other monitors with reading widgets instead of plain black')}
        </label>
      </Field>
      {g.focusShowWidgets && (
        <Field label={t('Panels — pick & drag to reorder')}>
          <FocusPanelPicker list={focusPanelList(g.focusPanels)} onChange={(next) => patch({ focusPanels: next })} />
        </Field>
      )}
      <p className="settings-note">
        {t('Cover panels need Chrome or Edge with the “window management” permission, pop-ups allowed, and a second monitor — otherwise this setup saves but nothing shows.')}{' '}
        {t('It’s specific to this device.')}
      </p>

      <Field label={t('Keep the screen awake')}>
        <label className="inline-check">
          <input
            type="checkbox"
            checked={g.keepAwake !== false}
            onChange={(e) => patch({ keepAwake: e.target.checked })}
          />
          {t('Hold the screen on while playback, read-aloud or a narration recording is running')}
        </label>
      </Field>
      <p className="settings-note">
        {t('A phone’s lock timer only resets when you touch the screen, and locking suspends the browser’s speech engine — so without this, read-aloud stops mid-sentence.')}{' '}
        {t('The lock is released the moment playback stops, and while it’s held the screen still dims normally.')}
      </p>

      <div className="field-section">{t('Section progress bar')}</div>
      <p className="settings-note">
        {t('Reading a subsection also puts you inside its chapter and its part, each a different distance from its end — this picks how many of those the heading bar draws.')}
      </p>
      <Field label={t('Show')}>
        <select
          value={g.sectionBarMode || 'single'}
          onChange={(e) => patch({ sectionBarMode: e.target.value })}
        >
          {SECTION_BAR_MODES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </Field>
      {(g.sectionBarMode || 'single') === 'cycle' && (
        <Field label={t('Seconds per level')}>
          <input
            type="number" min={2} max={60} step={1} style={{ width: 80 }}
            value={g.sectionBarCycleSecs ?? 6}
            onChange={(e) => patch({ sectionBarCycleSecs: Math.max(2, Math.min(60, Number(e.target.value) || 6)) })}
          />
        </Field>
      )}
      <p className="settings-note" style={{ marginTop: 4 }}>
        {t('A document with only one heading level looks the same in every mode — there is nothing to stack or rotate through.')}
      </p>

      <div className="field-section">{t('Collapsed controls')}</div>
      <p className="settings-note">
        {t('What the minimized dock carries.')}{' '}
        {t('It’s the bar you actually live with while reading, so keep the controls you use and drop the rest — an empty bar is a valid choice.')}
      </p>
      <div className="checkbox-group">
        {DOCK_MINI_ITEMS.map(([id, label]) => {
          const show = dockMiniShow(g.dockMiniItems);
          return (
            <label key={id} className="checkbox-pill">
              <input
                type="checkbox"
                checked={!!show[id]}
                onChange={(e) => patch({ dockMiniItems: { ...dockMiniShow(g.dockMiniItems), [id]: e.target.checked } })}
              />
              {label}
            </label>
          );
        })}
      </div>
      <p className="settings-note" style={{ marginTop: 4 }}>
        {t('The source-page pair only appears when the document has scanned pages and the Source view is open.')}
      </p>

      <div className="field-section">{t('Reading guard')}</div>
      <Field label={t('Idle grace period (seconds)')}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            type="number" min={5} max={600} step={5} style={{ width: 80 }}
            value={g.idleGraceSecs ?? 60}
            onChange={(e) => patch({ idleGraceSecs: Math.max(5, Math.min(600, Number(e.target.value) || 60)) })}
          />
          <span className="settings-note" style={{ margin: 0 }}>
            {t('How long a pause still counts as reading.')}{' '}
            {t('Longer gaps stop crediting active time — the AFK guard, so a bathroom break can’t wreck your WPM — and the mode chip goes idle after it.')}
          </span>
        </div>
      </Field>
      <Field label={t('Pointer movement counts as reading')}>
        <label className="inline-check" title={t('Reading a full screen before you scroll, or tracing the text with the pointer, is credited past the usual pause limits while the pointer keeps moving over the text.')}>
          <input type="checkbox" checked={g.attnCredit !== false} onChange={(e) => patch({ attnCredit: e.target.checked })} />
          {t('Count time while the pointer moves over the text')}
        </label>
      </Field>
      {g.attnCredit !== false && [
        ['attnMinPx', t('A movement is at least (pixels)'), 5, 500, 5, 40, t('Smaller movements, such as a bumped mouse, are ignored.')],
        ['attnHoldSecs', t('One movement counts for (seconds)'), 5, 300, 5, 30, t('You are taken to be reading for this long around each movement.')],
        ['attnMaxMins', t('Most credited to one still screen (minutes)'), 1, 60, 1, 10, t('However much the pointer moves, one pause is never credited more than this.')],
      ].map(([k, label, min, max, step, def, note]) => (
        <Field key={k} label={label}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="number" inputMode="numeric" min={min} max={max} step={step} style={{ width: 80 }} value={g[k] ?? def}
              onChange={(e) => patch({ [k]: Math.max(min, Math.min(max, Number(e.target.value) || def)) })} />
            <span className="settings-note" style={{ margin: 0 }}>{note}</span>
          </div>
        </Field>
      ))}
      <Field label={t('Blur everything when idle')}>
        <label className="inline-check" title={t('Once the grace period above elapses, blur the whole app behind a “paused” veil. Any key, click, scroll or tap brings it back.')}>
          <input
            type="checkbox"
            checked={!!g.blurWhenIdle}
            onChange={(e) => patch({ blurWhenIdle: e.target.checked })}
          />
          <span className="settings-note" style={{ margin: 0 }}>
            {t('Scroll reading has no playback to pause, so stepping away leaves the page readable while the guard has already stopped crediting time.')}{' '}
            {t('The veil makes that visible, so a distracted stretch can’t masquerade as reading — and nothing resumes until you say so.')}
          </span>
        </label>
      </Field>
      <Field label={t('Scroll-to-read break-out')}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <select
            value={String(g.scrollBreakWords ?? 600)}
            onChange={(e) => patch({ scrollBreakWords: Number(e.target.value) })}
          >
            <option value="0">{t('Never break out')}</option>
            <option value="1200">{t('Very tolerant ({n} words)', { n: 1200 })}</option>
            <option value="600">{t('Balanced ({n} — default)', { n: 600 })}</option>
            <option value="300">{t('Sensitive ({n} words)', { n: 300 })}</option>
            <option value="150">{t('Brittle ({n} words)', { n: 150 })}</option>
          </select>
          <span className="settings-note" style={{ margin: 0 }}>
            {t('How eagerly a fast scroll switches scroll-to-read off.')}{' '}
            {t('A brittle setting bails the moment you fling; a tolerant one lets you scroll hard and keep reading.')}{' '}
            {t('“Never” leaves it on no matter how fast you go (the tracker still won’t credit impossibly fast reading as pace).')}
          </span>
        </div>
      </Field>
      <Field label={t('Scroll tick size (lines)')}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <input
            type="number" min={1} max={20} step={1} style={{ width: 70 }}
            value={g.scrollTickLines ?? 2}
            onChange={(e) => patch({ scrollTickLines: Math.max(1, Math.min(20, Number(e.target.value) || 2)) })}
          />
          <span className="settings-note" style={{ margin: 0 }}>
            {t('How far one “scroll tick” moves.')}{' '}
            {t('Map the Scroll up/down a tick commands to any voice, gesture, clap or eye/face gesture in Biometric Controls for hands-free scrolling.')}
          </span>
        </div>
      </Field>
      <Field label={t('Scroll-mode nav uses ticks')}>
        <label className="inline-check">
          <input type="checkbox" checked={!!g.scrollNavTicks} onChange={(e) => patch({ scrollNavTicks: e.target.checked })} />
          {t('In scroll mode, make the nav buttons and biometric nav commands scroll by uniform ticks (like the keyboard) instead of jumping by word/line/paragraph')}
        </label>
      </Field>
      <Field label={t('Pause when text isn’t visible')}>
        <label className="inline-check">
          <input
            type="checkbox"
            checked={g.pauseWhenTextHidden !== false}
            onChange={(e) => patch({ pauseWhenTextHidden: e.target.checked })}
          />
          {t('Pause fast reading if the text scrolls off-screen (read-aloud keeps going)')}
        </label>
      </Field>

      <div className="field-section">{t('AI (Notes suite — optional)')}</div>
      <Field label={t('Anthropic API key')}>
        <input
          type="password"
          value={g.anthropicKey || ''}
          onChange={(e) => patch({ anthropicKey: e.target.value.trim() })}
          placeholder={t('sk-ant-… (from {site})', { site: 'console.anthropic.com' })}
          style={{ width: '100%' }}
        />
      </Field>
      <Field label={t('Model')}>
        <select value={g.anthropicModel || 'claude-sonnet-5'} onChange={(e) => patch({ anthropicModel: e.target.value })}>
          {ANTHROPIC_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </Field>
      <p className="settings-note">
        {t('Enables Summarize / Analyze / Discuss in Reader → Notes & Annotations.')}{' '}
        {t('The key is stored only on this device and is never synced; text you send (document excerpts + your notes) goes to Anthropic and spends your own API credits.')}
      </p>

      <div className="field-section">{t('Readwise (optional)')}</div>
      <Field label={t('Access token')}>
        <input type="password" value={g.readwiseKey || ''} onChange={(e) => patch({ readwiseKey: e.target.value.trim() })} placeholder={t('From {url}', { url: 'readwise.io/access_token' })} style={{ width: '100%' }}
          title={t('Lets Notes → “→ Readwise” send your highlights to your Readwise account. Stays on this device — never synced or saved in profiles.')} />
      </Field>
      <div className="field-section">{t('Translation (optional)')}</div>
      <Field label={t('Service')}>
        <select value={g.translateProvider || 'mymemory'} onChange={(e) => patch({ translateProvider: e.target.value })}>
          {TRANSLATE_PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </Field>
      {TRANSLATE_PROVIDERS.find((p) => p.id === (g.translateProvider || 'mymemory'))?.needsKey && (
        <Field label={t('API key')}>
          <input type="password" value={g.translateKey || ''} onChange={(e) => patch({ translateKey: e.target.value.trim() })} placeholder={t('Translation API key')} style={{ width: '100%' }} />
        </Field>
      )}
      {TRANSLATE_PROVIDERS.find((p) => p.id === (g.translateProvider || 'mymemory'))?.needsEndpoint && (
        <Field label={t('Endpoint')}>
          <input type="text" value={g.translateEndpoint || ''} onChange={(e) => patch({ translateEndpoint: e.target.value.trim() })} placeholder="https://your-libretranslate.example.com" style={{ width: '100%' }} />
        </Field>
      )}
      <Field label={t('Translate into')}>
        <select value={g.translateTarget || 'ja'} onChange={(e) => patch({ translateTarget: e.target.value })}>
          {TARGET_LANGS.map(([code, label]) => <option key={code} value={code}>{label} ({code})</option>)}
        </select>
      </Field>
      <Field label={t('Check it works')}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button type="button" disabled={!translateConfigured(g) || trBusy} onClick={testTranslate}>🌐 {t('Test')}</button>
          {trTest && <span className="settings-note" style={{ margin: 0 }}>{trTest}</span>}
        </div>
      </Field>
      <p className="settings-note">
        {t('Powers the Translate obscure mode and the side-by-side translation view (both in Settings → Tab Settings).')}{' '}
        {t('The source language follows your Document language above.')}{' '}
        {t('A key/endpoint stays on this device; the text of lines being translated is sent to the service.')}
      </p>

      <div className="field-section">{t('Table of contents')}</div>
      <p className="settings-note">
        {t('Icons shown on the ToC minimap bar for each hierarchy tier (Tier 0 = top, e.g. Book → Part → Chapter).')}{' '}
        {t('One emoji or character each.')}{' '}
        {t('Numeral display and per-tier numeral regex are per document — see Settings → Tab Settings.')}
      </p>
      <div className="toc-tier-icons">
        {Array.from({ length: 5 }, (_, lvl) => (
          <label key={lvl} className="toc-tier-icon-field">
            <span>{t('Tier {n}', { n: lvl })}</span>
            <input
              type="text"
              maxLength={3}
              value={(g.tocTierIcons || [])[lvl] || ''}
              onChange={(e) => {
                const icons = [...(g.tocTierIcons || [])];
                icons[lvl] = e.target.value;
                patch({ tocTierIcons: icons });
              }}
            />
          </label>
        ))}
      </div>
      </div>
    </Dialog>
  );
}
