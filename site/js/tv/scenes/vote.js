// AFSTEMNING — hovedperson: kategorikortene. Stemmesedlerne flyver hen på kortene ved resultatet.
import { html, useMemo } from '../../vendor/preact-htm.js';
import { Clock, Avatar, PlayerRow } from '../../ui/kit.js';
import { cx, colorVar } from '../../lib/util.js';
import { CATEGORY_BY_ID } from '../../../data/categories.js';
import { toast } from '../../game/lines.js';
import { useTick, ToastLine, RoomTag } from '../ui.js';

export function VoteScene({ st, view, tv }) {
  useTick(250);
  const v = st.vote || { options: [], winner: null, ballots: null };
  const n = st.players.length;
  const voted = view.voted || [];
  const byPid = useMemo(() => {
    const m = {};
    st.players.forEach((p) => {
      m[p.pid] = p;
    });
    return m;
  }, [st.players]);
  const decided = !!v.winner;
  const tie = decided && view.tiebreak ? byPid[view.tiebreak] : null;
  const line = useMemo(() => (decided ? toast('vote', { state: st, view, seed: st.seed }) : ''), [decided, st.step]);
  const r = st.round;
  const many = v.options.length;

  return html`<div class=${cx('tv-vote', decided && 'is-decided', !n && 'is-host')}>
    <header class="tv-head">
      <span class="tv-kicker">${r ? `Runde ${r.no} af ${r.of}` : 'Næste runde'}</span>
      <h1 class="tv-title">${decided ? 'Det blev …' : 'Hvad skal vi dyste i?'}</h1>
    </header>
    ${!decided && st.until ? html`<${Clock} startsAt=${st.at} endsAt=${st.until} now=${tv.now} class="tv-vote-clock" />` : null}
    <${RoomTag} rt=${tv.rt} class="tv-roomtag--tr" />

    <div class=${cx('tv-votecards', `tv-votecards--${many}`)}>
      ${v.options.map((id, i) => {
        const c = CATEGORY_BY_ID[id];
        if (!c) return null;
        const win = decided && v.winner === id;
        const ballots = (decided && v.ballots && v.ballots[id]) || [];
        return html`<button type="button" key=${id} class=${cx('tv-votecard', win && 'is-winner', decided && !win && 'is-loser')}
          style=${{ '--cat': colorVar(c.color), '--i': i, '--tilt': (i - 1) * 1.4 + 'deg' }}
          onClick=${() => !decided && tv.command('pick', id)} tabindex="-1">
          ${!n && !decided ? html`<span class="tv-votecard-key">${i + 1}</span>` : null}
          <span class="tv-votecard-disc" aria-hidden="true">${c.emoji}</span>
          <span class="tv-votecard-name">${c.name}</span>
          <span class="tv-votecard-tag">${c.tagline}</span>
          <span class="tv-votecard-ballots">
            ${ballots.map((pid, k) => (byPid[pid] ? html`<span key=${pid} class="tv-ballot" style=${{ '--k': k }}>
              <${Avatar} emoji=${byPid[pid].avatar} color=${byPid[pid].color} size=${ballots.length > 10 ? 'sm' : 'md'} title=${byPid[pid].name} />
            </span>` : null))}
          </span>
          ${decided && n ? html`<span class="tv-votecard-count">${ballots.length} ${ballots.length === 1 ? 'stemme' : 'stemmer'}</span>` : null}
        </button>`;
      })}
    </div>

    <footer class="tv-vote-foot">
      ${tie
        ? html`<div class="tv-tiebreak">
            <span class="tv-tiebreak-title">Stemmelighed! Sidstepladsen afgør …</span>
            <span class="tv-tiebreak-who"><${Avatar} emoji=${tie.avatar} color=${tie.color} size="lg" /> ${tie.name}</span>
          </div>`
        : decided
          ? html`<${ToastLine} text=${line} />`
          : n
            ? html`<div class="tv-vote-status">
                <span class="tv-vote-count"><b>${voted.length}</b> af ${n} har stemt</span>
                <${PlayerRow} players=${st.players} answered=${voted} size=${n > 12 ? 'avatar' : 'sm'} />
              </div>`
            : many === 2
              ? html`<div class="tv-hostpick">Værten vælger: tryk <kbd>1</kbd> eller <kbd>2</kbd></div>`
              : html`<div class="tv-hostpick">Værten vælger: tryk <kbd>1</kbd>, <kbd>2</kbd> eller <kbd>3</kbd></div>`}
    </footer>
  </div>`;
}
