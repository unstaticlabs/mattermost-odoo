import {useSyncExternalStore} from 'react';

// The note in the right-hand panel, after those that led to it. The browser
// keeps the last one for the window that the panel can move to.
const KEPT = 'com.unstaticlabs.odoo.note';
export type Open = {id: number; name: string};

let trail: Open[] | null = null;
const listeners = new Set<() => void>();
let show: () => void = () => {}; // eslint-disable-line no-empty-function

function current(): Open[] {
    if (!trail) {
        try {
            trail = [JSON.parse(localStorage.getItem(KEPT) || '')];
        } catch {
            trail = [];
        }
    }
    return trail;
}

function set(notes: Open[]) {
    trail = notes;
    localStorage.setItem(KEPT, JSON.stringify(notes[notes.length - 1]));
    listeners.forEach((listener) => listener());
}

export function onOpen(action: () => void) {
    show = action;
}

export function openNote(note: Open) {
    set([note]);
    show();
}

export const followNote = (note: Open) => set([...current(), note]);
export const goBack = () => set(current().slice(0, -1));

export function nameNote({id, name}: Open) {
    const last = current()[current().length - 1];
    if (last?.id === id && last.name !== name) {
        set([...current().slice(0, -1), {id, name}]);
    }
}

export function useTrail() {
    return useSyncExternalStore((listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
    }, current);
}
