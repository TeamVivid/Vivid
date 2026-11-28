/*
 * Vivid - A privacy focused alternative YouTube frontend inspired by Invidious and Nitter
 * Copyright (C) 2026  TheErrorExe, zUnpaid
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */


import { icon } from './icons.js';
import { escapeHtml } from './router.js';

function openDialog({ title, bodyHtml = '', confirmText = 'OK', cancelText = 'Cancel', danger = false, hideCancel = false, onReady }) {
  return new Promise((resolve) => {
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.innerHTML = `
      <form class="modal-box modal-sm" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
        <div class="modal-header">
          <h2 class="modal-title">${escapeHtml(title)}</h2>
          ${hideCancel ? '' : `<button type="button" class="modal-close-btn" data-dismiss aria-label="Close">${icon('close', 20, { stroke: 2.5 })}</button>`}
        </div>
        <div class="modal-body">${bodyHtml}</div>
        <div class="modal-footer">
          <button type="submit" class="${danger ? 'modal-btn-danger' : 'modal-btn-primary'}" data-confirm>${escapeHtml(confirmText)}</button>
        </div>
      </form>
    `;

    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      modal.remove();
      resolve(value);
    };

    modal._dismiss = () => finish(hideCancel ? true : null);

    const form = modal.querySelector('form');
    modal.querySelectorAll('[data-dismiss]').forEach(b => b.addEventListener('click', () => finish(hideCancel ? true : null)));
    modal.addEventListener('mousedown', (e) => { if (e.target === modal) modal._dismiss(); });

    document.body.appendChild(modal);
    const api = onReady ? onReady(modal, finish) : {};
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      finish(api?.getValue ? api.getValue() : true);
    });
    (modal.querySelector('input') || modal.querySelector('[data-confirm]')).focus();
  });
}

export function promptDialog({ title, label = '', placeholder = '', value = '', confirmText = 'Create' }) {
  return openDialog({
    title,
    confirmText,
    bodyHtml: `
      <div class="form-group" style="margin-bottom:0">
        ${label ? `<label for="dialog-input">${escapeHtml(label)}</label>` : ''}
        <input type="text" id="dialog-input" class="form-input" autocomplete="off" placeholder="${escapeHtml(placeholder)}" value="${escapeHtml(value)}">
      </div>`,
    onReady: (modal) => ({
      getValue: () => {
        const v = modal.querySelector('#dialog-input').value.trim();
        return v || null;
      },
    }),
  });
}

export function confirmDialog({ title, message = '', confirmText = 'Confirm', danger = false }) {
  return openDialog({
    title,
    confirmText,
    danger,
    bodyHtml: `<p class="dialog-message">${escapeHtml(message)}</p>`,
  }).then(r => r === true);
}

export function alertDialog({ title, message = '' }) {
  return openDialog({
    title,
    confirmText: 'OK',
    hideCancel: true,
    bodyHtml: `<p class="dialog-message">${escapeHtml(message)}</p>`,
  });
}

export function dismissTopModal() {
  const modals = document.querySelectorAll('.modal-backdrop, .settings-page');
  const top = modals[modals.length - 1];
  if (!top) return false;
  if (top._dismiss) top._dismiss();
  else top.remove();
  return true;
}
