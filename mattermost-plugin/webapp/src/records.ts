import manifest from 'manifest';
import {useEffect, useState} from 'react';

// What Odoo says of a record to the person who looks (docs/api.md, records/read).
type Named = {id: number; name: string; url: string};
export type Task = Named & {
    type: 'task';
    project: string | null;
    stage: string | null;
    closed: boolean;
    assignees: string[];
    deadline: string | null;
    late: boolean;
};
export type KnowledgeFile = Named & {type: 'note' | 'canvas'; project: string; excerpt: string};
export type Other = Named & {type: 'record'; kind: string; fields: Array<{label: string; value: string}>};
export type OdooRecord = Task | KnowledgeFile | Other;
export type Note = Named & {type: 'note' | 'canvas'; project: string; text: string};

// The links that appear together make one question.
const TOGETHER = 40;
const MOST_LINKS = 100;
const FRESH = 60 * 1000;
const MOST_KEPT = 500;

async function ask<T>(path: string, body?: unknown): Promise<T> {
    const basename = (window as unknown as {basename?: string}).basename || '';
    const token = (/(?:^|; )MMCSRF=([^;]*)/).exec(document.cookie)?.[1] || '';
    const response = await fetch(`${basename}/plugins/${manifest.id}/api/v1/${path}`, {
        credentials: 'same-origin',
        headers: {'X-Requested-With': 'XMLHttpRequest', 'X-CSRF-Token': token},
        ...(body ? {method: 'POST', body: JSON.stringify(body)} : {}),
    });
    if (!response.ok) {
        throw new Error(`The plugin answered ${response.status}.`);
    }
    return response.json();
}

export async function readNote(id: number) {
    return (await ask<{note: Note | null}>(`notes/${id}`)).note;
}

type Answer = {at: number; record: OdooRecord | null};
const answers = new Map<string, Answer>();
let waiting = new Map<string, Promise<void>>();
let next: {urls: string[]; done: Promise<void>} | null = null;

async function askFor(urls: string[]) {
    try {
        const {records} = await ask<{records: Array<OdooRecord | null>}>('records', {urls});
        urls.forEach((url, i) => {
            answers.delete(url);
            answers.set(url, {at: Date.now(), record: records[i] || null});
        });
        for (const url of [...answers.keys()].slice(0, Math.max(0, answers.size - MOST_KEPT))) {
            answers.delete(url);
        }
    } catch {
        // Odoo does not answer: the links stay links, and the next look asks again.
    } finally {
        urls.forEach((url) => waiting.delete(url));
    }
}

function load(url: string): Promise<void> {
    const known = answers.get(url);
    if (known && Date.now() - known.at < FRESH) {
        return Promise.resolve();
    }
    let answer = waiting.get(url);
    if (!answer) {
        if (!next || next.urls.length >= MOST_LINKS) {
            const urls: string[] = [];
            const batch = {
                urls,
                done: new Promise<void>((resolve) => {
                    setTimeout(() => {
                        if (next === batch) {
                            next = null;
                        }
                        askFor(urls).then(resolve);
                    }, TOGETHER);
                }),
            };
            next = batch;
        }
        next.urls.push(url);
        answer = next.done;
        waiting.set(url, answer);
    }
    return answer;
}

// useRecords gives the records behind these addresses, and undefined until
// Odoo has answered once. It asks again when the window comes back in front.
export function useRecords(urls: string[]): OdooRecord[] | undefined {
    const [, redraw] = useState(0);
    const [asked, setAsked] = useState('');
    const key = urls.join(' ');

    useEffect(() => {
        let gone = false;
        const look = async () => {
            await Promise.all(urls.map(load));
            if (!gone) {
                setAsked(key);
                redraw((n) => n + 1);
            }
        };
        look();
        window.addEventListener('focus', look);
        return () => {
            gone = true;
            window.removeEventListener('focus', look);
        };
    }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

    if (asked !== key && !urls.every((url) => answers.has(url))) {
        return undefined;
    }
    const seen = new Set<string>();
    return urls.map((url) => answers.get(url)?.record).filter((record): record is OdooRecord => {
        // Two addresses may lead to the same record.
        const same = record ? record.url : '';
        return Boolean(record) && !seen.has(same) && Boolean(seen.add(same));
    });
}

export function forgetRecords() {
    answers.clear();
    waiting = new Map();
    next = null;
}
