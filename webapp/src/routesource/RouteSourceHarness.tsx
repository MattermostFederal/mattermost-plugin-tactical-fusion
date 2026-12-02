import React from 'react';

import {ROUTE_SOURCE_KIND} from './types';

import OverlayPageHarness from '../page/OverlayPageHarness';

const RouteSourceHarness: React.FC<{source: string}> = ({source}) => (
    <OverlayPageHarness data={{mode: 'overlay', kind: ROUTE_SOURCE_KIND, props: {source}, packages: []}}/>
);

export default RouteSourceHarness;
