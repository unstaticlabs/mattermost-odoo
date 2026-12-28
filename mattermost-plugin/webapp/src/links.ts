const TICKS = /`+|~{3,}/g;
const ADDRESS = /https?:\/\/[^\s<>"'`|\\]+/g;

// An address of Odoo is short, and the plugin refuses a question above 64 KiB.
const LONGEST = 500;
const FILE = /^\/odoo\/(?:.*\/)?([1-9]\d*)\/(?:note|canvas)\/?$/;
const TASK = /\/(?:tasks|project\.task|my-tasks|all-tasks|action-[^/]+)\/(\d+)\/?$/;

function parse(address: string) {
    try {
        return new URL(address);
    } catch {
        return null;
    }
}

// The message without its code, which ends at the same signs as it starts with.
function withoutCode(message: string) {
    const ticks = [...message.matchAll(TICKS)];
    const last = new Map(ticks.map(([signs], i) => [signs, i]));
    let text = '';
    let at = 0;
    for (let i = 0; i < ticks.length; i++) {
        const [signs] = ticks[i];
        const start = ticks[i].index!;
        if (last.get(signs)! > i) {
            do {
                i++;
            } while (ticks[i][0] !== signs);
            text += message.slice(at, start) + ' ';
            at = ticks[i].index! + signs.length;
        } else if (signs.length >= 3) {
            // A block that nothing closes goes on to the end.
            return text + message.slice(at, start);
        }
    }
    return text + message.slice(at);
}

// An address ends before the signs of the sentence, and before a bracket that it does not open.
function trim(address: string) {
    let end = address;
    for (;;) {
        const last = end[end.length - 1];
        const opens = {')': '(', ']': '['}[last];
        if ('.,;:!?*_~'.includes(last) || (opens && end.split(last).length > end.split(opens).length)) {
            end = end.slice(0, -1);
        } else {
            return end;
        }
    }
}

// Odoo decides what an address leads to. This only keeps the question away
// from the links that name no record.
function namesARecord({hostname, pathname, search, hash}: URL) {
    if (hostname === 'github.com') {
        // The code of Odoo itself: github.com/odoo/odoo/pull/1.
        return false;
    }
    if (pathname === '/web' || pathname === '/mail/view') {
        return (/[?#&](?:res_)?id=\d/).test(search + hash);
    }
    return pathname.startsWith('/odoo/') && (FILE.test(pathname) || (/\/\d+\/?$/).test(pathname) || (/[?&]notes?=\d/).test(search));
}

// recordLinks gives the addresses in a message that may name an Odoo record,
// without the tasks that the post already shows as an attachment.
export function recordLinks(message: string, shown: number[] = []): string[] {
    if (!(/\/(?:odoo|web|mail)\b/).test(message)) {
        return [];
    }
    const found = new Set<string>();
    for (const [match] of withoutCode(message).matchAll(ADDRESS)) {
        // [https://…](https://…): the text of a link ends where its address starts.
        for (const part of match.split('](')) {
            const url = part.length <= LONGEST ? parse(trim(part)) : null;
            if (url && url.href.length <= LONGEST && namesARecord(url) && !shown.includes(Number(TASK.exec(url.pathname)?.[1]))) {
                found.add(url.href);
            }
        }
    }
    return [...found].slice(0, 20);
}

// noteId is the id in the address of a note page or a canvas page of this Odoo.
export function noteId(href: string, odoo: string): number | null {
    const url = parse(href);
    const found = url && url.origin === parse(odoo)?.origin && FILE.exec(url.pathname);
    return found ? Number(found[1]) : null;
}
