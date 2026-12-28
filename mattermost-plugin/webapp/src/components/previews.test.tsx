/** @jest-environment jsdom */

import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {Provider} from 'react-redux';
import {onOpen} from 'reader';
import {forgetRecords} from 'records';
import {legacy_createStore as createStore} from 'redux';

import NotePanel, {NoteTitle} from './note_panel';
import RecordCards from './record_cards';

const ODOO = 'https://odoo.test/odoo';
const TASK = {type: 'task', id: 12, name: 'Fix the kiln', url: `${ODOO}/project.task/12`, project: 'Workshop', stage: 'Doing', closed: false, assignees: ['Ada', 'Bo'], deadline: '2020-01-02', late: true};
const NOTE = {type: 'note', id: 5, name: 'Weekly meeting', url: `${ODOO}/5/note`, project: 'Workshop', excerpt: 'We chose blue.'};
const MAKER = {type: 'record', id: 7, name: 'Glass maker', url: `${ODOO}/res.partner/7`, kind: 'Contact', fields: [{label: 'City', value: 'Nice'}]};

function state(posts: Record<string, unknown>, locale = 'en') {
    return createStore(() => ({entities: {users: {currentUserId: 'me', profiles: {me: {locale}}}, posts: {posts}}}) as never);
}

const answer = (body: unknown) => ({ok: true, json: async () => body});
const fetchMock = jest.fn();
let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
    jest.useFakeTimers();
    forgetRecords();
    fetchMock.mockReset();
    Object.defineProperties(window, {
        fetch: {configurable: true, value: fetchMock},
        IS_REACT_ACT_ENVIRONMENT: {configurable: true, value: true, writable: true},
        PostUtils: {configurable: true,
            value: {
                formatText: (text: string) => text,
                messageHtmlToComponent: (html: string) => <div dangerouslySetInnerHTML={{__html: html}}/>,
            }},
    });
    document.cookie = 'MMCSRF=token';
    container = document.body.appendChild(document.createElement('div'));
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    jest.useRealTimers();
});

const wait = (time = 50) => act(async () => {
    jest.advanceTimersByTime(time);
});
const show = (element: React.ReactNode, store: ReturnType<typeof state>) => act(async () => root.render(<Provider store={store}>{element}</Provider>));
const asked = (call: number) => JSON.parse(fetchMock.mock.calls[call][1].body).urls;

test('shows the records of several posts with one question, then keeps them', async () => {
    const store = state({
        a: {message: `${TASK.url} and ${NOTE.url}`, props: {}},
        b: {message: `${MAKER.url} ${ODOO}/project.task/99`, props: {}},
        c: {message: 'Nothing here', props: {}},
        d: {message: TASK.url, props: {usl_odoo_task_ids: [12]}},
    });
    fetchMock.mockResolvedValue(answer({records: [TASK, NOTE, MAKER, null]}));
    const posts = ['a', 'b', 'c', 'd'].map((id) => (
        <RecordCards
            key={id}
            postId={id}
        />
    ));
    await show(posts, store);
    expect(container.querySelectorAll('.odoo-card--loading')).toHaveLength(4);
    await wait();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(asked(0)).toEqual([TASK.url, NOTE.url, MAKER.url, `${ODOO}/project.task/99`]);
    expect(fetchMock.mock.calls[0][0]).toBe('/plugins/com.unstaticlabs.odoo/api/v1/records');
    expect(fetchMock.mock.calls[0][1].headers['X-CSRF-Token']).toBe('token');

    const cards = [...container.querySelectorAll('.odoo-card')].map((card) => [...card.querySelectorAll('strong, a, span, p, button')].map((part) => part.textContent));
    expect(cards).toEqual([
        ['Fix the kiln', 'Workshop', 'Doing', 'Ada, Bo', 'Overdue since Jan 2, 2020'],
        ['Weekly meeting', 'Workshop', 'We chose blue.', 'Read the note'],
        ['Glass maker', 'Contact', 'City Nice'],
    ]);

    // Nothing is asked again within a minute, then only when the window comes back in front.
    await show([], store);
    await show(posts, store);
    act(() => {
        window.dispatchEvent(new Event('focus'));
    });
    await wait();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await wait(61_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    act(() => {
        window.dispatchEvent(new Event('focus'));
    });
    await wait();
    expect(fetchMock).toHaveBeenCalledTimes(2);
});

test('a link stays a link when Odoo does not answer', async () => {
    fetchMock.mockResolvedValue({ok: false, status: 502});
    await show(<RecordCards postId='a'/>, state({a: {message: NOTE.url}}));
    await wait();
    expect(container.textContent).toBe('');
    expect(container.querySelector('.odoo-card')).toBeNull();
});

test('shows three records, then the others on demand', async () => {
    const many = [1, 2, 3, 4, 5].map((id) => ({...MAKER, id, url: `${ODOO}/res.partner/${id}`}));
    fetchMock.mockResolvedValue(answer({records: many}));
    await show(<RecordCards postId='a'/>, state({a: {message: many.map(({url}) => url).join(' ')}}, 'fr'));
    await wait();
    expect(container.querySelectorAll('.odoo-card')).toHaveLength(3);
    const more = [...container.querySelectorAll('button')].pop()!;
    expect(more.textContent).toBe('Afficher 2 de plus');
    await act(async () => more.click());
    expect(container.querySelectorAll('.odoo-card')).toHaveLength(5);
});

test('reads a note, and those it links to, without leaving the conversation', async () => {
    const open = jest.fn();
    onOpen(open);
    const store = state({a: {message: NOTE.url}});
    fetchMock.mockImplementation(async (path: string) => {
        if (path.endsWith('/records')) {
            return answer({records: [NOTE]});
        }
        const id = Number(path.split('/').pop());
        return answer({note: id === 5 ? {...NOTE, text: `Blue. <a href="${ODOO}/6/note">The transcript</a>`} : {...NOTE, id: 6, name: 'Transcript', text: 'Ada: blue?'}});
    });
    await show(
        <>
            <RecordCards postId='a'/>
            <h1><NoteTitle/></h1>
            <NotePanel/>
        </>, store);
    await wait();
    await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'Read the note')!.click());
    expect(open).toHaveBeenCalledTimes(1);
    const text = () => container.querySelector('.odoo-note__text')!.textContent;
    expect([container.querySelector('h1')!.textContent, text()]).toEqual(['Weekly meeting', 'Blue. The transcript']);
    expect(container.querySelector<HTMLAnchorElement>('.odoo-note__bar a')!.href).toBe(NOTE.url);

    // A picture leads to the page of this note in Odoo: the browser opens it.
    const link = container.querySelector<HTMLAnchorElement>('.odoo-note__text a')!;
    const other = link.href;
    link.href = NOTE.url;
    const click = new MouseEvent('click', {bubbles: true, cancelable: true});
    let kept = true;
    window.addEventListener('click', (event) => {
        kept = !event.defaultPrevented;
        event.preventDefault();
    }, {once: true});
    await act(async () => {
        link.dispatchEvent(click);
    });
    expect([kept, text()]).toEqual([true, 'Blue. The transcript']);
    link.href = other;

    await act(async () => container.querySelector<HTMLAnchorElement>('.odoo-note__text a')!.click());
    expect([container.querySelector('h1')!.textContent, text()]).toEqual(['Transcript', 'Ada: blue?']);
    expect(open).toHaveBeenCalledTimes(1);
    await act(async () => container.querySelector<HTMLButtonElement>('.odoo-note__bar button')!.click());
    expect(text()).toBe('Blue. The transcript');
    expect(container.querySelector('.odoo-note__bar button')).toBeNull();
});

test('says why a note is not there', async () => {
    fetchMock.mockResolvedValueOnce({ok: false, status: 502}).mockResolvedValue(answer({note: null}));
    await show(<NotePanel/>, state({}));
    expect(container.querySelector('.odoo-note__text')!.textContent).toBe('Odoo did not answer.Try again');
    await act(async () => container.querySelector<HTMLButtonElement>('.odoo-note__text button')!.click());
    expect(container.querySelector('.odoo-note__text')!.textContent).toBe('This note no longer exists, or you do not have access to it.');
});
