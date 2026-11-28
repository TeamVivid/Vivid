import { openSavePlaylistModal } from './pages/watch.js';
import { icon } from './icons.js';

const videos = new Map();

export function videoMenuButton(v, thumbnailUrl) {
  const id = v.videoId || v.id;
  if (!id) return '';
  videos.set(id, {
    videoId: id,
    title: v.title || '',
    author: v.author || '',
    authorId: v.authorId || '',
    authorUrl: v.authorUrl || '',
    views: v.views || '',
    publishDate: v.publishDate || '',
    thumbnailUrl,
    duration: v.duration || '',
  });
  return `<button type="button" class="video-menu-btn" data-vid="${id}" aria-label="More options" aria-haspopup="menu">${icon('more', 18)}</button>`;
}

let openMenu = null;
let openBtn = null;

function closeMenu() {
  openMenu?.remove();
  openBtn?.classList.remove('open');
  openMenu = openBtn = null;
}

function showMenu(btn) {
  const menu = document.createElement('div');
  menu.className = 'video-menu';
  menu.setAttribute('role', 'menu');
  menu.dataset.vid = btn.dataset.vid;
  menu.innerHTML = `
    <button type="button" role="menuitem" data-act="audio">${icon('headphones', 18)}<span>Audio only</span></button>
    <button type="button" role="menuitem" data-act="playlist">${icon('bookmark', 18)}<span>Add to playlist</span></button>
    <button type="button" role="menuitem" data-act="share">${icon('share', 18)}<span>Share</span></button>`;
  document.body.appendChild(menu);

  const r = btn.getBoundingClientRect();
  const mw = menu.offsetWidth;
  const mh = menu.offsetHeight;
  const gap = 6;
  let top = r.top - mh - gap;
  if (top < gap) top = Math.min(r.bottom + gap, window.innerHeight - mh - gap);
  const left = Math.max(gap, Math.min(r.right - mw, window.innerWidth - mw - gap));
  menu.style.top = `${Math.max(gap, top)}px`;
  menu.style.left = `${left}px`;

  btn.classList.add('open');
  openMenu = menu;
  openBtn = btn;
}

document.addEventListener('click', (e) => {
  const item = e.target.closest('.video-menu [data-act]');
  const btn = e.target.closest('.video-menu-btn[data-vid]');

  if (item) {
    const v = videos.get(item.parentElement.dataset.vid);
    closeMenu();
    if (!v) return;
    if (item.dataset.act === 'audio') {
      location.hash = `#/watch?v=${v.videoId}&audio=1`;
    } else if (item.dataset.act === 'playlist') {
      openSavePlaylistModal(v);
    } else {
      const url = `${location.origin}${location.pathname}#/watch?v=${v.videoId}`;
      if (navigator.share) navigator.share({ title: v.title, url }).catch(() => {});
      else navigator.clipboard.writeText(url);
    }
    return;
  }

  if (btn) {
    const same = btn === openBtn;
    closeMenu();
    if (!same) showMenu(btn);
    return;
  }

  if (openMenu && !e.target.closest('.video-menu')) closeMenu();
});

window.addEventListener('hashchange', closeMenu);
window.addEventListener('resize', closeMenu);
window.addEventListener('scroll', closeMenu, { passive: true, capture: true });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && openMenu) { closeMenu(); e.preventDefault(); }
});
