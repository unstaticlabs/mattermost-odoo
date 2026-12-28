import {recordLinks} from 'links';
import React, {useEffect, useMemo, useState} from 'react';
import {useSelector} from 'react-redux';
import {openNote} from 'reader';
import {useRecords} from 'records';
import type {OdooRecord} from 'records';
import {useWords} from 'words';

import type {GlobalState} from '@mattermost/types/store';

import ExternalLink from './external_link';

const SHOWN = 3;

function Facts({record}: {record: OdooRecord}) {
    const {words, day} = useWords();
    if (record.type === 'task') {
        const late = record.late && !record.closed;
        return (
            <div className='odoo-card__facts'>
                {record.project && <span>{record.project}</span>}
                {record.stage && <span>{record.stage}</span>}
                {record.assignees.length > 0 && <span>{record.assignees.join(', ')}</span>}
                {record.deadline &&
                    <span className={late ? 'odoo-card__late' : ''}>
                        {(late ? words.late : words.due)(day(record.deadline))}
                    </span>
                }
            </div>
        );
    }
    if (record.type === 'record') {
        return (
            <div className='odoo-card__facts'>
                <span>{record.kind}</span>
                {record.fields.map(({label, value}) => <span key={label}>{`${label} ${value}`}</span>)}
            </div>
        );
    }
    return (
        <>
            <div className='odoo-card__facts'><span>{record.project}</span></div>
            {record.excerpt && <p className='odoo-card__excerpt'>{record.excerpt}</p>}
        </>
    );
}

function Card({record}: {record: OdooRecord}) {
    const {words} = useWords();
    const file = record.type === 'note' || record.type === 'canvas';
    return (
        <div className='odoo-card'>
            {file ? <strong className='odoo-card__name'>{record.name}</strong> : (
                <ExternalLink
                    className='odoo-card__name odoo-card__action'
                    href={record.url}
                >
                    {record.name}
                </ExternalLink>
            )}
            <Facts record={record}/>
            {file &&
                <button
                    type='button'
                    className='btn btn-tertiary btn-sm odoo-card__action'
                    onClick={() => openNote({id: record.id, name: record.name})}
                >
                    {record.type === 'note' ? words.readNote : words.readCanvas}
                </button>
            }
        </div>
    );
}

function Cards({urls, onHeightChange}: {urls: string[]; onHeightChange?: () => void}) {
    const {words} = useWords();
    const [all, setAll] = useState(false);
    const records = useRecords(urls);
    const count = records?.length;

    useEffect(() => {
        onHeightChange?.();
    }, [count, all, onHeightChange]);

    if (!records) {
        return (
            <div className='odoo-cards'>
                {urls.slice(0, SHOWN).map((url) => (
                    <div
                        key={url}
                        className='odoo-card odoo-card--loading'
                    />
                ))}
            </div>
        );
    }
    if (!records.length) {
        return null;
    }
    const shown = all ? records : records.slice(0, SHOWN);
    return (
        <div className='odoo-cards'>
            {shown.map((record) => (
                <Card
                    key={record.url}
                    record={record}
                />
            ))}
            {shown.length < records.length &&
                <button
                    type='button'
                    className='btn btn-tertiary btn-sm'
                    onClick={() => setAll(true)}
                >
                    {words.more(records.length - shown.length)}
                </button>
            }
        </div>
    );
}

// RecordCards shows, under a message, the Odoo records that it links to.
export default function RecordCards({postId, onHeightChange}: {postId: string; onHeightChange?: () => void}) {
    const post = useSelector((state: GlobalState) => state.entities.posts.posts[postId]);
    const message = post?.message || '';
    const state = post?.state;
    const shown = post?.props?.usl_odoo_task_ids as number[] | undefined;
    const urls = useMemo(() => (state ? [] : recordLinks(message, shown?.map(Number))), [message, shown, state]);
    return urls.length ? (
        <Cards
            urls={urls}
            onHeightChange={onHeightChange}
        />
    ) : null;
}
