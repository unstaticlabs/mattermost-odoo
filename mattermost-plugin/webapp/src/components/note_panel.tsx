import {noteId} from 'links';
import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {followNote, goBack, nameNote, useTrail} from 'reader';
import {readNote} from 'records';
import type {Note} from 'records';
import {useWords} from 'words';

import ExternalLink from './external_link';

type PostUtils = {
    formatText(text: string, options: {markdown: boolean; atMentions: boolean; mentionHighlight: boolean}): string;
    messageHtmlToComponent(html: string, options: {mentions: boolean}): React.ReactNode;
};

function Text({note}: {note: Note}) {
    return useMemo(() => {
        const {formatText, messageHtmlToComponent} = (window as unknown as {PostUtils: PostUtils}).PostUtils;
        const html = formatText(note.text, {markdown: true, atMentions: false, mentionHighlight: false});
        return <>{messageHtmlToComponent(html, {mentions: false})}</>;
    }, [note.text]);
}

export function NoteTitle() {
    const trail = useTrail();
    const name = trail[trail.length - 1]?.name || 'Odoo';
    return (
        <span
            className='odoo-note__title'
            title={name}
        >
            {name}
        </span>
    );
}

// NotePanel is where one reads a whole note, next to the conversation.
export default function NotePanel() {
    const {words} = useWords();
    const trail = useTrail();
    const id = trail[trail.length - 1]?.id;
    const [read, setRead] = useState<{id: number; note?: Note | null}>();

    const load = useCallback(() => {
        let gone = false;
        setRead(undefined);
        if (id) {
            readNote(id).then((note) => {
                if (!gone) {
                    setRead({id, note});
                    if (note) {
                        nameNote(note);
                    }
                }
            }).catch(() => !gone && setRead({id}));
        }
        return () => {
            gone = true;
        };
    }, [id]);
    useEffect(load, [load]);

    const note = read?.id === id ? read?.note : undefined;

    // A link to another note opens here, and one to this note, such as a picture, in Odoo.
    const follow = (event: React.MouseEvent) => {
        const link = (event.target as Element).closest('a');
        const other = note && link && noteId(link.href, note.url);
        if (other && other !== id && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
            event.preventDefault();
            event.stopPropagation();
            followNote({id: other, name: link.textContent || ''});
        }
    };

    let content;
    if (!read) {
        content = (
            <div
                className='odoo-note__loading'
                role='status'
                aria-label={words.loading}
            />
        );
    } else if (note) {
        content = note.text ? <Text note={note}/> : <p>{words.empty}</p>;
    } else if (note === null) {
        content = <p>{words.missing}</p>;
    } else {
        content = (
            <>
                <p>{words.failed}</p>
                <button
                    type='button'
                    className='btn btn-tertiary btn-sm'
                    onClick={load}
                >
                    {words.retry}
                </button>
            </>
        );
    }
    return (
        <div className='odoo-note'>
            <div className='odoo-note__bar'>
                {trail.length > 1 &&
                    <button
                        type='button'
                        className='btn btn-tertiary btn-sm'
                        onClick={goBack}
                    >
                        {words.back}
                    </button>
                }
                {note &&
                    <>
                        <span className='odoo-note__project'>{note.project}</span>
                        <ExternalLink href={note.url}>{words.open}</ExternalLink>
                    </>
                }
            </div>
            <div
                key={id}
                className='odoo-note__text'
                onClickCapture={follow}
            >
                {content}
            </div>
        </div>
    );
}
