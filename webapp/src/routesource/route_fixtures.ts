export const ISSUE_EXAMPLE = {
    version: '7',
    title: 'QA700 / 09RQT',
    routes: [
        {
            label: 'A011',
            stops: [
                {label: 'FT HOOD', lat: 31.134, lon: -97.775},
                {label: 'ROBERT GRA', airport: 'KGRK'},
                {label: 'RAMSTEIN', airport: 'ETAR'},
                {label: 'DHAHRAN IN', airport: 'OEDR'},
                {label: 'CAMP ARIF', unresolved: 'ambiguous'},
            ],
        },
    ],
};

export const TWO_ROUTES = {
    version: '1',
    title: 'Two routes',
    routes: [
        {
            label: 'A011',
            stops: [
                {label: 'FT HOOD', lat: 31.134, lon: -97.775},
                {label: 'HICKAM', lat: 21.3353, lon: -157.9483},
            ],
        },
        {
            label: 'B022',
            stops: [
                {label: 'GUAM', lat: 13.584, lon: 144.93},
                {label: 'KADENA', lat: 26.3516, lon: 127.7692},
                {label: 'OSAN', lat: 37.0906, lon: 127.0296},
            ],
        },
    ],
};

export const UNRESOLVED_ENDS = {
    version: '3',
    routes: [
        {
            label: 'C033',
            stops: [
                {label: 'ORIGIN CAMP', unresolved: 'no such place'},
                {label: 'POE', lat: 31.134, lon: -97.775},
                {label: 'POD', lat: 26.2654, lon: 50.152},
                {label: 'DEST CAMP', unresolved: 'ambiguous'},
            ],
        },
    ],
};
