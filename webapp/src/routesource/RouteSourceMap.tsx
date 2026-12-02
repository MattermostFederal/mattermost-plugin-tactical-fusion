import React from 'react';

import type {PlacedRoute} from './place';
import {routeSourceLabel, routeSourceLegs, routeSourceMarkers} from './place';

import type {Camera} from '../decorators/location/map/camera';
import LocationMap from '../decorators/location/map/LocationMap';

export const RouteSourceMap: React.FC<{
    routes: readonly PlacedRoute[];
    openAt?: Camera;
}> = ({routes, openAt}) => (
    <LocationMap
        lat={null}
        lon={null}
        cellDegLat={0}
        cellDegLon={0}
        region=''
        pending={false}
        extentLabel={routeSourceLabel(routes)}
        markers={routeSourceMarkers(routes)}
        geometries={routeSourceLegs(routes)}
        fill={true}
        openAt={openAt}
    />
);
