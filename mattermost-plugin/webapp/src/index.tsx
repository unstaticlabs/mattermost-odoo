// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import manifest from 'manifest';
import React from 'react';
import type {Store} from 'redux';

import type {GlobalState} from '@mattermost/types/store';

import type {PluginRegistry} from 'types/mattermost-webapp';

import NotePanel, {NoteTitle} from './components/note_panel';
import RecordCards from './components/record_cards';
import StatusSetting from './components/status_setting';
import {onOpen} from './reader';

import './styles.scss';

export default class Plugin {
    public async initialize(registry: PluginRegistry, store: Store<GlobalState>) {
        registry.registerAdminConsoleCustomSetting('Status', StatusSetting, {showTitle: true});
        registry.registerPostMessageAttachmentComponent(RecordCards);
        const {showRHSPlugin} = registry.registerRightHandSidebarComponent(NotePanel, <NoteTitle/>);
        onOpen(() => store.dispatch(showRHSPlugin));
    }
}

declare global {
    interface Window {
        registerPlugin(pluginId: string, plugin: Plugin): void;
    }
}

window.registerPlugin(manifest.id, new Plugin());
