import type React from 'react';

export const pageLayout = {
    root: {position: 'fixed', inset: 0, display: 'flex', flexDirection: 'column'},
    map: {flex: 1, minHeight: 0},
    bar: {
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'baseline',
        gap: '4px 16px',
        padding: '10px 16px',
        fontSize: 13,
        background: 'var(--center-channel-bg)',
        borderTop: '1px solid rgba(var(--center-channel-color-rgb), 0.12)',
    },
    what: {fontWeight: 600},
    empty: {padding: '24px 16px'},
} satisfies Record<string, React.CSSProperties>;
