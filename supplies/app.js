
// ============================================================
// SOC SUPPLY REQUESTS V1.0.0
// Security Operations Center
// ============================================================

// FIREBASE IMPORTS

import {
    initializeApp
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';

import {
    getAuth,
    signInWithEmailAndPassword,
    onAuthStateChanged,
    signOut,
    sendPasswordResetEmail
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';

import {
    getDatabase,
    ref,
    onValue,
    push,
    set,
    runTransaction,
    serverTimestamp,
    get
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';


// ============================================================
// FIREBASE CONFIGURATION
// SOC APPLICATIONS ONLY
// ============================================================

const config = {
    apiKey: 'AIzaSyBAprn7WzVmbkob-v14kNpBYUYizNmW3ZA',
    authDomain: 'soc-applications.firebaseapp.com',
    databaseURL: 'https://soc-applications-default-rtdb.firebaseio.com/',
    projectId: 'soc-applications',
    storageBucket: 'soc-applications.firebasestorage.app',
    messagingSenderId: '1088841297178',
    appId: '1:1088841297178:web:82518c51604f01635e90a3'
};

const app = initializeApp(config);
const auth = getAuth(app);
const db = getDatabase(app);

const base = 'soc/supply_requests';


// ============================================================
// APPLICATION VARIABLES
// ============================================================

const $ = id => document.getElementById(id);

const msg = s => {
    $('message').textContent = s;
};

const today = () =>
    new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'America/Los_Angeles',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(new Date());

const norm = s =>
    s.trim().toLowerCase().replace(/\s+/g, ' ');

let records = [];
let role = '';
let tab = 'active';
let connected = false;
let unsubs = [];
let edit = null;
let epoch = 0;

const status = r =>
    r.arrived
        ? 'Received'
        : r.ordered
            ? 'Ordered'
            : 'Pending';


// ============================================================
// LIVE CONNECTION STATUS
// ============================================================

function updateControls() {

    $('submit').disabled = !connected || !role;

    $('connection').textContent = connected
        ? '● Live connection'
        : '○ Offline — saving disabled';

}


// ============================================================
// USER LOGIN
// ============================================================

$('loginForm').onsubmit = async e => {

    e.preventDefault();

    try {

        msg('');

        await signInWithEmailAndPassword(
            auth,
            $('email').value.trim(),
            $('password').value
        );

        $('password').value = '';

    } catch (e) {

        msg('Sign-in failed: ' + e.message);

    }

};


// ============================================================
// PASSWORD RESET
// ============================================================

$('reset').onclick = async () => {

    try {

        await sendPasswordResetEmail(
            auth,
            $('email').value.trim()
        );

        msg(
            'If this account is eligible, ' +
            'a reset email has been requested.'
        );

    } catch (e) {

        msg(e.message);

    }

};

$('logout').onclick = () => signOut(auth);


// ============================================================
// AUTHENTICATION AND USER PERMISSIONS
// ============================================================

onAuthStateChanged(auth, async user => {

    const token = ++epoch;

    unsubs.forEach(f => f());

    unsubs = [];
    role = '';
    records = [];
    connected = false;

    updateControls();

    $('app').hidden = true;
    $('login').hidden = !!user;

    if ($('edit').open) {
        $('edit').close();
    }

    if (!user) return;

    try {

        const snap = await get(
            ref(db, 'soc/users/' + user.uid)
        );

        if (token !== epoch) return;

        role = snap.val()?.role || '';

        if (!['employee', 'manager'].includes(role)) {

            msg(
                'Account not authorized. ' +
                'Ask your administrator to assign a role.'
            );

            await signOut(auth);
            return;

        }

        $('identity').textContent =
            user.email + ' · ' + role;

        $('name').value =
            user.email.split('@')[0];

        $('export').hidden = role !== 'manager';

        $('app').hidden = false;

        msg('');

        render();

        // Monitor Firebase connection.

        unsubs.push(
            onValue(
                ref(db, '.info/connected'),
                s => {

                    connected = s.val() === true;

                    updateControls();

                }
            )
        );

        // Live supply request synchronization.

        unsubs.push(
            onValue(
                ref(db, base),
                s => {

                    records = Object.entries(
                        s.val() || {}
                    ).map(
                        ([id, r]) => ({ ...r, id })
                    ).sort(
                        (a, b) => b.createdAt - a.createdAt
                    );

                    render();

                },
                e => msg(
                    'Database read failed: ' + e.message
                )
            )
        );

    } catch (e) {

        if (token === epoch) {

            msg(e.message);

            await signOut(auth);

        }

    }

});


// ============================================================
// DUPLICATE REQUEST WARNING
// ============================================================

$('item').oninput = () => {

    const duplicate = records.some(
        r =>
            !r.arrived &&
            norm(r.item) === norm($('item').value)
    );

    $('duplicate').textContent = duplicate
        ? 'An active request for this item already exists.'
        : '';

};


// ============================================================
// SUBMIT NEW SUPPLY REQUEST
// ============================================================

$('requestForm').onsubmit = async e => {

    e.preventDefault();

    if (!connected || !role) return;

    const item = $('item').value.trim();
    const name = $('name').value.trim();
    const reason = $('reason').value.trim();

    if (!item || !name || !reason) {

        return msg('Please complete all fields.');

    }

    const duplicate = records.some(
        r => !r.arrived && norm(r.item) === norm(item)
    );

    if (
        duplicate &&
        !confirm(
            'This item already has an active request. ' +
            'Submit another?'
        )
    ) {

        return;

    }

    $('submit').disabled = true;

    try {

        // Creates an individual record.
        // Does not overwrite existing requests.

        const r = push(ref(db, base));

        await set(r, {

            requestedBy: name,
            item: item,
            quantity: Number($('qty').value),
            reason: reason,

            requested: today(),
            ordered: '',
            arrived: '',

            createdBy: auth.currentUser.uid,
            createdAt: serverTimestamp(),

            updatedBy: auth.currentUser.uid,
            updatedAt: serverTimestamp()

        });

        $('item').value = '';
        $('reason').value = '';
        $('qty').value = '1';
        $('duplicate').textContent = '';

        msg('Request saved.');

    } catch (e) {

        msg('Save failed: ' + e.message);

    } finally {

        updateControls();

    }

};


// ============================================================
// TABLE HELPERS
// ============================================================

function cell(tr, v) {

    const td = document.createElement('td');

    td.textContent = v ?? '';

    tr.append(td);

    return td;

}


function headers(names) {

    $('head').replaceChildren();

    const tr = document.createElement('tr');

    for (const n of names) {

        const th = document.createElement('th');

        th.textContent = n;

        tr.append(th);

    }

    $('head').append(tr);

}


// ============================================================
// SEARCH AND FILTERING
// ============================================================

function matching() {

    const q = norm($('search').value);

    return records.filter(r =>

        (
            tab === 'all' ||
            tab === 'history' ||
            (
                tab === 'archive'
                    ? r.arrived
                    : !r.arrived
            )
        )

        &&

        norm([

            r.id,
            r.item,
            r.requestedBy,
            r.reason,
            r.requested,
            r.ordered,
            r.arrived,
            status(r)

        ].join(' ')).includes(q)

    );

}


// ============================================================
// SUPPLY HISTORY
// ============================================================

function history() {

    const map = new Map();

    for (const r of matching()) {

        const k = norm(r.item);

        const v = map.get(k) || {

            item: r.item,
            ordered: '',
            arrived: '',
            quantity: 0

        };

        if (r.ordered > v.ordered) {

            v.ordered = r.ordered;

        }

        if (r.arrived > v.arrived) {

            v.arrived = r.arrived;

        }

        if (r.arrived) {

            v.quantity += r.quantity;

        }

        map.set(k, v);

    }

    return [...map.values()].sort(
        (a, b) => a.item.localeCompare(b.item)
    );

}


// ============================================================
// RENDER APPLICATION DASHBOARD
// ============================================================

function render() {

    $('pending').textContent =
        records.filter(
            r => !r.ordered && !r.arrived
        ).length;

    $('ordered').textContent =
        records.filter(
            r => r.ordered && !r.arrived
        ).length;

    $('received').textContent =
        records.filter(
            r => r.arrived
        ).length;

    $('rows').replaceChildren();


    // SUPPLY HISTORY TAB

    if (tab === 'history') {

        headers([

            'Item',
            'Last ordered',
            'Last received',
            'Total received'

        ]);

        for (const r of history()) {

            const tr = document.createElement('tr');

            [

                r.item,
                r.ordered || '—',
                r.arrived || '—',
                r.quantity

            ].forEach(v => cell(tr, v));

            $('rows').append(tr);

        }

        return;

    }


    // REQUEST TABLE HEADERS

headers([

    'Date requested',
    'Requested by',
    'Item description',
    'Quantity',
    'Reason for request',
    'Date ordered',
    'Date arrived',
    'Status',

    ...(role === 'manager' ? ['Action'] : [])

]);


    // REQUEST TABLE ROWS
// REQUEST TABLE ROWS

for (const r of matching()) {

    const tr = document.createElement('tr');

    [

        r.requested,
        r.requestedBy,
        r.item,
        r.quantity,
        r.reason,
        r.ordered || '—',
        r.arrived || '—'

    ].forEach(v => cell(tr, v));

    cell(tr, status(r)).className =
        status(r).toLowerCase();

    // MANAGER CONTROLS

    if (role === 'manager') {

        const td = cell(tr, '');

        const b = document.createElement('button');

        b.textContent = r.arrived
            ? 'Reopen'
            : r.ordered
                ? 'Receive'
                : 'Order';

        b.onclick = () => startEdit(r);

        td.append(b);

    }

    $('rows').append(tr);

}
       // EMPTY TABLE MESSAGE

    if (!$('rows').children.length) {

        const tr = document.createElement('tr');

        const td = cell(tr, 'No matching requests.');

        td.colSpan = role === 'manager' ? 9 : 8;

        $('rows').append(tr);

    }

} // Closes the render() function


// ============================================================
// APPLICATION TABS
// ============================================================
// ============================================================
// APPLICATION TABS
// ============================================================

$('tabs').onclick = e => {

    if (!e.target.dataset.tab) return;

    tab = e.target.dataset.tab;

    for (
        const b of $('tabs').querySelectorAll('button')
    ) {

        b.setAttribute(
            'aria-pressed',
            String(b.dataset.tab === tab)
        );

    }

    render();

};

$('search').oninput = render;


// ============================================================
// ORDERING AND RECEIVING
// ============================================================

function startEdit(r) {

    if (!connected) {

        return msg(
            'Offline. Try again when connected.'
        );

    }

    edit = { ...r };


    // REOPEN ARCHIVED REQUEST

    if (r.arrived) {

        if (
            confirm('Reopen this received request?')
        ) {

            saveEdit('');

        }

        return;

    }


    // SELECT ORDERED OR RECEIVED DATE

    $('editTitle').textContent =

        (r.ordered ? 'Receive: ' : 'Order: ') +
        r.item;

    $('actionDate').value = today();

    $('actionDate').min =
        r.ordered || r.requested;

    $('actionDate').max = today();

    $('edit').showModal();

}


$('cancel').onclick = () => {

    $('edit').close();

};


$('editForm').onsubmit = e => {

    e.preventDefault();

    saveEdit($('actionDate').value);

    $('edit').close();

};


// ============================================================
// SAVE MANAGER CHANGES
// ============================================================

async function saveEdit(date) {

    const old = edit;

    if (
        !old ||
        !connected ||
        role !== 'manager'
    ) return;

    try {

        const result = await runTransaction(

            ref(db, base + '/' + old.id),

            r => {

                if (
                    !r ||
                    r.ordered !== old.ordered ||
                    r.arrived !== old.arrived
                ) return;

                return {

                    ...r,

                    ...(

                        old.arrived

                            ? { arrived: '' }

                            : old.ordered

                                ? { arrived: date }

                                : { ordered: date }

                    ),

                    updatedBy: auth.currentUser.uid,

                    updatedAt: serverTimestamp()

                };

            },

            { applyLocally: false }

        );

        msg(

            result.committed

                ? 'Request updated.'

                : 'Request changed elsewhere; ' +
                  'please refresh your selection.'

        );

    } catch (e) {

        msg('Update failed: ' + e.message);

    }

}


// ============================================================
// CSV EXPORT
// ============================================================

$('export').onclick = () => {

    const rows = tab === 'history'

        ? [

            [
                'Item',
                'Last ordered',
                'Last received',
                'Total received'
            ],

            ...history().map(r => [

                r.item,
                r.ordered,
                r.arrived,
                r.quantity

            ])

        ]

        : [

            [

                'Request ID',
                'Date requested',
                'Requested by',
                'Item',
                'Quantity',
                'Reason',
                'Date ordered',
                'Date arrived',
                'Status'

            ],

            ...matching().map(r => [

                r.id,
                r.requested,
                r.requestedBy,
                r.item,
                r.quantity,
                r.reason,
                r.ordered,
                r.arrived,
                status(r)

            ])

        ];

    const csv = rows.map(

        row => row.map(v => {

            let s = String(v ?? '');

            if (/^[\s]*[=+\-@]/.test(s)) {

                s = "'" + s;

            }

            return '"' + s.replaceAll('"', '""') + '"';

        }).join(',')

    ).join('\r\n');

    const url = URL.createObjectURL(

        new Blob(

            ['\ufeff', csv],

            { type: 'text/csv' }

        )

    );

    const a = document.createElement('a');

    a.href = url;

    a.download = 'SOC-supplies-' + today() + '.csv';

    a.click();

    setTimeout(

        () => URL.revokeObjectURL(url),

        1000

    );

};


// ============================================================
// END OF SOC SUPPLY REQUESTS V1.0.0
// ============================================================
