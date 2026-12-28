import React from 'react';

// A link to Odoo, in a new tab. The one of Mattermost is not open to plugins.
export default function ExternalLink({href, className, children}: {href: string; className?: string; children: React.ReactNode}) {
    return (
        // eslint-disable-next-line @mattermost/use-external-link
        <a
            className={className}
            href={href}
            target='_blank'
            rel='noopener noreferrer'
        >
            {children}
        </a>
    );
}
