/** @jest-environment jsdom */

import {execFileSync} from 'child_process';
import {mkdtempSync, readFileSync, rmSync} from 'fs';
import {tmpdir} from 'os';
import {join} from 'path';

import React, {act} from 'react';
import {createRoot} from 'react-dom/client';

type RegisterSetting = (name: string, component: React.ComponentType, options: {showTitle: boolean}) => void;
type RegisteredPlugin = {
    initialize(registry: Record<string, unknown>, store: unknown): Promise<void>;
};

function buildPluginBundle() {
    const output = mkdtempSync(join(tmpdir(), 'mattermost-odoo-host-'));
    try {
        execFileSync(process.execPath, [
            require.resolve('webpack/bin/webpack.js'),
            '--mode=production',
            '--output-path', output,
        ], {timeout: 30_000});
        return readFileSync(join(output, 'main.js'), 'utf8');
    } finally {
        rmSync(output, {recursive: true, force: true});
    }
}

test('registers and renders the production Status setting with host React', async () => {
    const registerPlugin = jest.fn<void, [string, RegisteredPlugin]>();
    const registerSetting = jest.fn<void, Parameters<RegisterSetting>>();
    const statusResponse = {
        ok: true,
        json: async () => ({
            settings: [{key: 'OdooURL', source: 'settings', valid: true}],
            odoo: {reachable: true, version: 'qa', webhook_configured: true},
        }),
    };
    let completeStatus!: (value: typeof statusResponse) => void;
    const pendingStatus = new Promise<typeof statusResponse>((resolve) => {
        completeStatus = resolve;
    });
    const fetchStatus = jest.fn().
        mockReturnValueOnce(pendingStatus).
        mockResolvedValueOnce({ok: false, status: 503});
    Object.defineProperties(window, {
        React: {configurable: true, value: React},
        ReactRedux: {configurable: true, value: {useSelector: jest.fn()}},
        registerPlugin: {configurable: true, value: registerPlugin},
        fetch: {configurable: true, value: fetchStatus},
        IS_REACT_ACT_ENVIRONMENT: {configurable: true, value: true, writable: true},
    });

    const script = document.createElement('script');
    script.textContent = buildPluginBundle();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
        document.head.appendChild(script);
        expect(registerPlugin).toHaveBeenCalledTimes(1);
        const [id, plugin] = registerPlugin.mock.calls[0];
        expect(id).toBe('com.unstaticlabs.odoo');
        const registerAttachment = jest.fn();
        const registerPanel = jest.fn(() => ({showRHSPlugin: {type: 'show'}}));
        await plugin.initialize({
            registerAdminConsoleCustomSetting: registerSetting,
            registerPostMessageAttachmentComponent: registerAttachment,
            registerRightHandSidebarComponent: registerPanel,
        }, {});
        expect(registerAttachment).toHaveBeenCalledWith(expect.any(Function));
        expect(registerPanel).toHaveBeenCalledWith(expect.any(Function), expect.anything());

        expect(registerSetting).toHaveBeenCalledWith('Status', expect.any(Function), {showTitle: true});
        const [, StatusSetting] = registerSetting.mock.calls[0];
        await act(async () => root.render(<StatusSetting/>));
        expect(container.textContent).toBe('Loading...');
        expect(fetchStatus).toHaveBeenCalledWith('/plugins/com.unstaticlabs.odoo/api/v1/status', {
            credentials: 'same-origin',
            headers: {'X-Requested-With': 'XMLHttpRequest'},
        });
        await act(async () => completeStatus(statusResponse));
        expect(container.textContent).toContain('Odoo answers. Module version qa.');
        const retry = container.querySelector('button');
        expect(retry?.textContent).toBe('Check again');
        await act(async () => retry?.click());
        expect(fetchStatus).toHaveBeenCalledTimes(2);
        expect(container.querySelector('[role="alert"], .alert-warning')?.textContent).toBe(
            'The plugin answered 503.',
        );
    } finally {
        await act(async () => root.unmount());
        script.remove();
        container.remove();
    }
}, 35_000);
