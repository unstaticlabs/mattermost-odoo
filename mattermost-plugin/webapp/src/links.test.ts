import {noteId, recordLinks} from 'links';

const ODOO = 'https://odoo.test';

test('finds the addresses that name a record, once each', () => {
    const message = [
        `See ${ODOO}/odoo/project.task/12, (${ODOO}/odoo/project/3/tasks/13) and **${ODOO}/odoo/5/note**.`,
        `[The plan](${ODOO}/odoo/knowledge/6/canvas) [${ODOO}/odoo/res.partner/7](${ODOO}/odoo/res.partner/7)`,
        `<${ODOO}/odoo/knowledge?view_type=usl_folders&notes=5-8> ${ODOO}/web#id=9&model=project.task ${ODOO}/mail/view?model=project.task&res_id=10`,
        `${ODOO}/odoo/project.task/12`,
    ].join('\n');
    expect(recordLinks(message)).toEqual([
        '/odoo/project.task/12',
        '/odoo/project/3/tasks/13',
        '/odoo/5/note',
        '/odoo/knowledge/6/canvas',
        '/odoo/res.partner/7',
        '/odoo/knowledge?view_type=usl_folders&notes=5-8',
        '/web#id=9&model=project.task',
        '/mail/view?model=project.task&res_id=10',
    ].map((path) => ODOO + path));
});

test('asks nothing for code, for other pages and for tasks that the post shows', () => {
    expect(recordLinks(`\`${ODOO}/odoo/5/note\` and\n\`\`\`\n${ODOO}/odoo/5/note\n\`\`\``)).toEqual([]);
    expect(recordLinks(`${ODOO}/odoo/settings ${ODOO}/odoo/knowledge https://github.com/odoo/odoo/pull/5 http://[odoo/5/note`)).toEqual([]);
    expect(recordLinks(`${ODOO}/odoo/project.task/12 ${ODOO}/odoo/12/note`, [12])).toEqual([`${ODOO}/odoo/12/note`]);
});

test('knows the pages of the notes of this Odoo', () => {
    expect(noteId(`${ODOO}/odoo/5/note`, `${ODOO}/odoo/1/note`)).toBe(5);
    expect(noteId(`${ODOO}/odoo/knowledge/6/canvas?heading=a`, ODOO)).toBe(6);
    expect(noteId('https://other.test/odoo/5/note', ODOO)).toBeNull();
    expect(noteId(`${ODOO}/odoo/project.task/5`, ODOO)).toBeNull();
});

test('takes no time with a message made to be slow', () => {
    const start = performance.now();
    for (const odd of [')', '`', '~', '[', '](', '`a', '` `` ', `${ODOO}/odoo/5/note)`, `${ODOO}/odoo/5/note](`]) {
        recordLinks(`${ODOO}/odoo/5/note${odd.repeat(16000)}`);
    }
    expect(performance.now() - start).toBeLessThan(2000);
    expect(recordLinks(`${ODOO}/odoo/${'😀'.repeat(100)}/5/note ${ODOO}/odoo/6/note`)).toEqual([`${ODOO}/odoo/6/note`]);
});
