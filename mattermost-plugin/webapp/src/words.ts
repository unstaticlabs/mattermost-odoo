import {useSelector} from 'react-redux';

import type {GlobalState} from '@mattermost/types/store';

const ENGLISH = {
    readNote: 'Read the note',
    readCanvas: 'Read the text',
    more: (count: number) => `Show ${count} more`,
    due: (day: string) => `Due ${day}`,
    late: (day: string) => `Overdue since ${day}`,
    open: 'Open in Odoo',
    back: 'Back',
    empty: 'This note is empty.',
    missing: 'This note no longer exists, or you do not have access to it.',
    failed: 'Odoo did not answer.',
    retry: 'Try again',
    loading: 'Loading the note',
};

const FRENCH: typeof ENGLISH = {
    readNote: 'Lire la note',
    readCanvas: 'Lire le texte',
    more: (count) => `Afficher ${count} de plus`,
    due: (day) => `Échéance le ${day}`,
    late: (day) => `En retard depuis le ${day}`,
    open: 'Ouvrir dans Odoo',
    back: 'Retour',
    empty: 'Cette note est vide.',
    missing: 'Cette note n’existe plus, ou vous n’y avez pas accès.',
    failed: 'Odoo n’a pas répondu.',
    retry: 'Réessayer',
    loading: 'Chargement de la note',
};

export function useWords() {
    const locale = useSelector((state: GlobalState) => state.entities.users.profiles[state.entities.users.currentUserId]?.locale) || 'en';
    const day = (date: string) => {
        const [year, month, number] = date.split('-').map(Number);
        const other = year !== new Date().getFullYear();
        return new Date(year, month - 1, number).toLocaleDateString(locale, {day: 'numeric', month: 'short', ...(other && {year: 'numeric'})});
    };
    return {words: locale.startsWith('fr') ? FRENCH : ENGLISH, day};
}
