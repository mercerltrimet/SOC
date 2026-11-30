
// ============================================================
// SOC SUPPLY REQUESTS V1.0.8
// Employee access without authentication
// Manager login
// Smart supply warnings - pending and recently received
// ============================================================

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
    update,
    serverTimestamp,
    get
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';


// ============================================================
// FIREBASE CONFIGURATION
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
const statusBase = 'soc/supply_status';


// ============================================================
// APPLICATION VARIABLES
// ============================================================

const $ = id => document.getElementById(id);

const msg = text => {
    $('message').textContent = text;
};

const today = () =>
    new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'America/Los_Angeles',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(new Date());

const norm = text =>
    String(text ?? '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');

let records = [];
let role = 'employee';
let tab = 'active';
let connected = false;
let authReady = false;
let loaded = false;
let submitting = false;
let signingIn = false;
let savingEdit = false;
let deleting = false;
let syncing = false;
let edit = null;
let epoch = 0;
let stopRequests = null;

const status = r =>
    r.arrived
        ? 'Received'
        : r.ordered
            ? 'Ordered'
            : 'Pending';

function isManager() {
    return role === 'manager' &&
           authReady &&
           !!auth.currentUser;
}

function statusRecord(r) {
    return {
        item: r.item,
        ordered: r.ordered || '',
        arrived: r.arrived || ''
    };
}


// ============================================================
// CONNECTION STATUS
// ============================================================

function updateControls() {

    $('submit').disabled =
        !connected ||
        !authReady ||
        submitting ||
        signingIn;

    $('managerLogin').disabled =
        signingIn || !authReady || submitting;

    $('signInButton').disabled =
        signingIn || submitting;

    $('logout').disabled =
        signingIn ||
        submitting ||
        savingEdit ||
        deleting ||
        syncing;

    $('connection').textContent =

        !connected
            ? '○ Connecting to database...'

            : !authReady
                ? 'Checking session...'

                : isManager() && !loaded
                    ? 'Loading requests...'

                    : '● Live connection';

}

onValue(
    ref(db, '.info/connected'),
    snapshot => {

        connected = snapshot.val() === true;

        updateControls();

    }
);


// ============================================================
// EMPLOYEE AND MANAGER VIEW
// ============================================================

function updateView() {

    const manager = isManager();

    $('app').hidden = false;
    $('managerLogin').hidden = manager;
    $('logout').hidden = !manager;
    $('export').hidden = !manager;

    $('identity').textContent = manager
        ? 'Manager Mode — ' + auth.currentUser.email
        : 'Employee Access';

    $('identity').classList.toggle(
        'manager-label',
        manager
    );

    const stats =
        document.querySelector('.stats');

    if (stats) {
        stats.hidden = !manager;
    }

    const dashboard =
        $('tabs').closest('section');

    if (dashboard) {
        dashboard.hidden = !manager;
    }

    if (manager) {
        $('login').hidden = true;
    }

    updateControls();
    render();

}


// ============================================================
// MANAGER LOGIN
// ============================================================

$('managerLogin').onclick = () => {

    $('login').hidden = !$('login').hidden;

    if (!$('login').hidden) {
        $('email').focus();
    }

};

$('closeLogin').onclick = () => {

    $('login').hidden = true;
    $('password').value = '';

};

$('loginForm').onsubmit = async e => {

    e.preventDefault();

    if (
        signingIn ||
        submitting ||
        !authReady
    ) return;

    signingIn = true;

    updateControls();

    try {

        msg('Signing in...');

        await signInWithEmailAndPassword(
            auth,
            $('email').value.trim(),
            $('password').value
        );

        $('password').value = '';

    } catch (error) {

        msg('Sign-in failed: ' + error.message);

    } finally {

        signingIn = false;

        updateControls();

    }

};


// ============================================================
// PASSWORD RESET
// ============================================================

$('reset').onclick = async () => {

    const email = $('email').value.trim();

    if (!email) {
        return msg('Enter your manager email first.');
    }

    try {

        await sendPasswordResetEmail(auth, email);

        msg(
            'If eligible, a password reset email ' +
            'has been requested.'
        );

    } catch (error) {

        msg('Password reset failed: ' + error.message);

    }

};


// ============================================================
// MANAGER LOGOUT
// ============================================================

$('logout').onclick = async () => {

    if (
        signingIn ||
        submitting ||
        savingEdit ||
        deleting ||
        syncing
    ) return;

    try {

        await signOut(auth);

        $('login').hidden = true;
        $('password').value = '';

        msg('Returned to Employee Access.');

    } catch (error) {

        msg('Logout failed: ' + error.message);

    }

};


// ============================================================
// AUTHENTICATION STATE
// No anonymous authentication
// ============================================================

onAuthStateChanged(auth, async user => {

    const token = ++epoch;

    authReady = false;

    if (stopRequests) {
        stopRequests();
        stopRequests = null;
    }

    role = 'employee';
    records = [];
    loaded = false;
    edit = null;

    if ($('edit').open) {
        $('edit').close();
    }

    updateView();

    // Employee access requires no account.

    if (!user) {

        authReady = true;

        updateView();

        return;

    }

    // Clear any obsolete anonymous session.

    if (user.isAnonymous) {

        try {
            await signOut(auth);
        } catch (error) {
            msg('Session error: ' + error.message);
        }

        return;

    }

    try {

        const snapshot = await get(
            ref(db, 'soc/users/' + user.uid)
        );

        if (token !== epoch) return;

        const accountRole =
            snapshot.val()?.role || '';

        if (accountRole !== 'manager') {

            await signOut(auth);

            msg('Manager permissions are required.');

            return;

        }

        role = 'manager';
        authReady = true;

        if (!$('name').value.trim()) {

            $('name').value =
                user.email?.split('@')[0] || '';

        }

        updateView();

        msg('Manager login successful.');

        let firstLoad = true;

        stopRequests = onValue(

            ref(db, base),

            snapshot => {

                if (token !== epoch) return;

                records = Object.entries(
                    snapshot.val() || {}
                ).map(
                    ([id, record]) => ({
                        ...record,
                        id
                    })
                ).sort(
                    (a, b) =>
                        b.createdAt - a.createdAt
                );

                loaded = true;

                render();
                updateControls();

                // Populate warning index for older requests.

                if (firstLoad) {

                    firstLoad = false;

                    syncSupplyStatus();

                }

            },

            error => {

                if (token !== epoch) return;

                records = [];
                loaded = false;

                render();
                updateControls();

                msg(
                    'Database read failed: ' +
                    error.message
                );

            }

        );

    } catch (error) {

        if (token !== epoch) return;

        try {
            await signOut(auth);
        } catch (logoutError) {
            console.error(logoutError);
        }

        msg('Manager access failed: ' + error.message);

    }

});


// ============================================================
// SYNCHRONIZE EXISTING REQUESTS
// Creates warning entries for older supply records.
// Does not modify existing private request data.
// ============================================================

async function syncSupplyStatus() {

    if (
        !isManager() ||
        !loaded ||
        syncing
    ) return;

    syncing = true;

    updateControls();

    try {

        const snapshot = await get(
            ref(db, statusBase)
        );

        const existing = snapshot.val() || {};

        const changes = {};

        for (const record of records) {

            const wanted = statusRecord(record);

            const current = existing[record.id];

            if (
                !current ||
                current.item !== wanted.item ||
                current.ordered !== wanted.ordered ||
                current.arrived !== wanted.arrived
            ) {

                changes[
                    statusBase + '/' + record.id
                ] = wanted;

            }

        }

        if (Object.keys(changes).length) {

            await update(ref(db), changes);

            msg(
                'Existing supply warning history synchronized.'
            );

        }

    } catch (error) {

        msg(
            'Warning index sync failed. ' +
            'Sign out and sign back in to retry. ' +
            error.message
        );

    } finally {

        syncing = false;

        updateControls();

    }

}


// ============================================================
// SUPPLY DROPDOWN
// ============================================================

function selectedItem() {

    const selection = $('itemSelect').value;

    if (selection === '__other__') {

        return $('otherItem').value.trim();

    }

    return selection.trim();

}

$('itemSelect').onchange = () => {

    const other =
        $('itemSelect').value === '__other__';

    $('otherField').hidden = !other;

    $('otherItem').required = other;

    $('duplicate').textContent = '';

    if (other) {

        $('otherItem').focus();

    } else {

        $('otherItem').value = '';

    }

};

$('otherItem').oninput = () => {

    $('duplicate').textContent = '';

};


// ============================================================
// SMART SUPPLY WARNINGS
// Checks only limited public status information.
// ============================================================

function daysSince(date) {

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) {
        return Infinity;
    }

    const current =
        Date.parse(today() + 'T00:00:00Z');

    const previous =
        Date.parse(date + 'T00:00:00Z');

    return Math.floor(
        (current - previous) / 86400000
    );

}

async function checkSupplyWarning(item) {

    const snapshot = await get(
        ref(db, statusBase)
    );

    const entries = Object.values(
        snapshot.val() || {}
    ).filter(
        r => norm(r.item) === norm(item)
    );

    const pending = entries.some(
        r => !r.ordered && !r.arrived
    );

    const awaiting = entries.some(
        r => r.ordered && !r.arrived
    );

    const recent = entries
        .filter(r => {

            const days = daysSince(r.arrived);

            return days >= 0 && days <= 14;

        })
        .sort(
            (a, b) =>
                b.arrived.localeCompare(a.arrived)
        );

    const warnings = [];

    if (pending) {

        warnings.push(
            'This item already has a pending request.'
        );

    }

    if (awaiting) {

        warnings.push(
            'This item has already been ordered ' +
            'and is awaiting delivery.'
        );

    }

    if (recent.length) {

        const days = daysSince(recent[0].arrived);

        warnings.push(

            days === 0

                ? 'This item was received today.'

                : 'This item was received ' +
                  days +
                  (days === 1 ? ' day ago.' : ' days ago.')

        );

    }

    // No pending or recent requests.
    // Submit without an extra confirmation.

    if (!warnings.length) {
        return true;
    }

    return confirm(

        'CONFIRM SUPPLY REQUEST\n\n' +

        item + '\n\n' +

        warnings.join('\n\n') +

        '\n\nAre you sure additional supplies are needed?\n\n' +

        'Click OK to submit anyway, or Cancel to return.'

    );

}


// ============================================================
// SUBMIT SUPPLY REQUEST
// ============================================================

$('requestForm').onsubmit = async e => {

    e.preventDefault();

    if (
        !connected ||
        !authReady ||
        submitting ||
        signingIn
    ) return;

    const item = selectedItem();
    const name = $('name').value.trim();
    const reason = $('reason').value.trim();
    const quantity = Number($('qty').value);

    if (!item || !name || !reason) {

        return msg('Please complete all fields.');

    }

    if (
        item.length > 160 ||
        name.length > 100 ||
        reason.length > 500
    ) {

        return msg(
            'One or more fields exceed the allowed length.'
        );

    }

    if (
        !Number.isInteger(quantity) ||
        quantity < 1 ||
        quantity > 100000
    ) {

        return msg('Enter a valid quantity.');

    }

    submitting = true;

    updateControls();

    const startEpoch = epoch;

    try {

        msg('');

        // Check pending and received items.

        const confirmed =
            await checkSupplyWarning(item);

        if (!confirmed) {

            msg('Request canceled.');

            return;

        }

        if (
            epoch !== startEpoch ||
            !connected ||
            !authReady
        ) {

            return msg(
                'Connection changed. Please submit again.'
            );

        }

        const uid =
            auth.currentUser?.uid || 'guest';

        const id =
            push(ref(db, base)).key;

        const record = {

            requestedBy: name,
            item: item,
            quantity: quantity,
            reason: reason,

            requested: today(),
            ordered: '',
            arrived: '',

            createdBy: uid,
            createdAt: serverTimestamp(),

            updatedBy: uid,
            updatedAt: serverTimestamp()

        };

        // Save the request and warning index together.

        await update(ref(db), {

            [base + '/' + id]: record,

            [statusBase + '/' + id]:
                statusRecord(record)

        });

        $('itemSelect').value = '';
        $('otherItem').value = '';
        $('otherField').hidden = true;
        $('otherItem').required = false;

        $('reason').value = '';
        $('qty').value = '1';
        $('duplicate').textContent = '';

        msg('Supply request saved successfully: ' + item);

    } catch (error) {

        msg(
            'Unable to check or save the request. ' +
            'Please try again. ' +
            error.message
        );

    } finally {

        submitting = false;

        updateControls();

    }

};


// ============================================================
// TABLE HELPERS
// ============================================================

function cell(tr, value) {

    const td = document.createElement('td');

    td.textContent = value ?? '';

    tr.append(td);

    return td;

}

function headers(names) {

    $('head').replaceChildren();

    const tr = document.createElement('tr');

    for (const name of names) {

        const th = document.createElement('th');

        th.textContent = name;

        tr.append(th);

    }

    $('head').append(tr);

}


// ============================================================
// SEARCH AND FILTERING
// ============================================================

function matching() {

    const query = norm($('search').value);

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

            r.item,
            r.requestedBy,
            r.reason,
            r.requested,
            r.ordered,
            r.arrived,
            status(r)

        ].join(' ')).includes(query)

    );

}


// ============================================================
// SUPPLY HISTORY
// ============================================================

function history() {

    const map = new Map();

    for (const r of matching()) {

        const key = norm(r.item);

        const value = map.get(key) || {

            item: r.item,
            ordered: '',
            arrived: '',
            quantity: 0

        };

        if (r.ordered > value.ordered) {

            value.ordered = r.ordered;

        }

        if (r.arrived > value.arrived) {

            value.arrived = r.arrived;

        }

        if (r.arrived) {

            value.quantity += Number(r.quantity);

        }

        map.set(key, value);

    }

    return [...map.values()].sort(
        (a, b) => a.item.localeCompare(b.item)
    );

}


// ============================================================
// DASHBOARD RENDERING
// ============================================================

function render() {

    $('rows').replaceChildren();

    if (!isManager()) {

        $('pending').textContent = '0';
        $('ordered').textContent = '0';
        $('received').textContent = '0';

        $('head').replaceChildren();

        return;

    }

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

        if (!$('rows').children.length) {

            const tr = document.createElement('tr');

            const td = cell(
                tr,
                loaded
                    ? 'No supply history found.'
                    : 'Loading requests...'
            );

            td.colSpan = 4;

            $('rows').append(tr);

        }

        return;

    }


    // REQUEST TABLE

    headers([

        'Date requested',
        'Requested by',
        'Item description',
        'Quantity',
        'Reason for request',
        'Date ordered',
        'Date arrived',
        'Status',
        'Actions'

    ]);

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


        // ORDER / RECEIVE / REOPEN

        const actions = cell(tr, '');

        actions.style.whiteSpace = 'nowrap';

        const actionButton =
            document.createElement('button');

        actionButton.textContent = r.arrived
            ? 'Reopen'
            : r.ordered
                ? 'Receive'
                : 'Order';

        actionButton.onclick = () =>
            startEdit(r);

        actions.append(actionButton);


        // DELETE REQUEST

        const deleteButton =
            document.createElement('button');

        deleteButton.textContent = 'Delete';

        deleteButton.style.background = '#b91c1c';
        deleteButton.style.color = '#ffffff';
        deleteButton.style.marginLeft = '6px';
        deleteButton.style.borderColor = '#b91c1c';

        deleteButton.onclick = () =>
            deleteRequest(r);

        actions.append(deleteButton);

        $('rows').append(tr);

    }

    if (!$('rows').children.length) {

        const tr = document.createElement('tr');

        const td = cell(
            tr,
            loaded
                ? 'No matching requests.'
                : 'Loading requests...'
        );

        td.colSpan = 9;

        $('rows').append(tr);

    }

}


// ============================================================
// APPLICATION TABS
// ============================================================

$('tabs').onclick = e => {

    if (!isManager()) return;

    if (!e.target.dataset.tab) return;

    tab = e.target.dataset.tab;

    for (
        const button of
        $('tabs').querySelectorAll('button')
    ) {

        button.setAttribute(
            'aria-pressed',
            String(button.dataset.tab === tab)
        );

    }

    render();

};

$('search').oninput = render;


// ============================================================
// MANAGER ORDERING AND RECEIVING
// ============================================================

function startEdit(r) {

    if (!isManager()) return;

    if (!connected || !loaded) {

        return msg(
            'Offline. Try again when connected.'
        );

    }

    if (savingEdit || deleting || syncing) return;

    edit = { ...r };

    if (r.arrived) {

        if (confirm('Reopen this received request?')) {

            saveEdit('');

        } else {

            edit = null;

        }

        return;

    }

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

    edit = null;

};

$('editForm').onsubmit = e => {

    e.preventDefault();

    saveEdit($('actionDate').value);

    $('edit').close();

};


// ============================================================
// SAVE MANAGER CHANGES
// Keeps the warning index synchronized.
// ============================================================

async function saveEdit(date) {

    const old = edit;

    if (
        !old ||
        !connected ||
        !loaded ||
        !isManager() ||
        savingEdit ||
        deleting ||
        syncing
    ) return;

    savingEdit = true;

    updateControls();

    try {

        const snapshot = await get(
            ref(db, base + '/' + old.id)
        );

        const current = snapshot.val();

        if (
            !current ||
            current.ordered !== old.ordered ||
            current.arrived !== old.arrived
        ) {

            return msg(
                'Request changed elsewhere. ' +
                'Please select it again.'
            );

        }

        if (!isManager() || !connected) {

            return msg('Manager connection unavailable.');

        }

        const changed = {

            ...current,

            ...(
                old.arrived

                    ? { arrived: '' }

                    : old.ordered

                        ? { arrived: date }

                        : { ordered: date }
            )

        };

        const path = base + '/' + old.id;

        await update(ref(db), {

            [path + '/ordered']: changed.ordered,

            [path + '/arrived']: changed.arrived,

            [path + '/updatedBy']:
                auth.currentUser.uid,

            [path + '/updatedAt']:
                serverTimestamp(),

            [statusBase + '/' + old.id]:
                statusRecord(changed)

        });

        msg('Request updated successfully.');

    } catch (error) {

        msg('Update failed: ' + error.message);

    } finally {

        savingEdit = false;
        edit = null;

        updateControls();

    }

}


// ============================================================
// MANAGER DELETE REQUEST
// Removes the matching warning entry as well.
// ============================================================

async function deleteRequest(record) {

    if (!isManager()) return;

    if (!connected || !loaded) {

        return msg(
            'Offline. Unable to delete request.'
        );

    }

    if (deleting || savingEdit || syncing) return;

    const confirmed = confirm(

        'PERMANENTLY DELETE REQUEST?\n\n' +

        'Item: ' + record.item + '\n' +

        'Quantity: ' + record.quantity + '\n' +

        'Requested by: ' + record.requestedBy +

        '\n\nThis request will be removed from ' +

        'all views, archives and supply history.\n\n' +

        'This action cannot be undone.'

    );

    if (!confirmed) return;

    deleting = true;

    updateControls();

    try {

        await update(ref(db), {

            [base + '/' + record.id]: null,

            [statusBase + '/' + record.id]: null

        });

        msg('Request deleted: ' + record.item);

    } catch (error) {

        msg('Delete failed: ' + error.message);

    } finally {

        deleting = false;

        updateControls();

    }

}


// ============================================================
// MANAGER CSV EXPORT
// ============================================================

$('export').onclick = () => {

    if (!isManager() || !loaded) return;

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

        row => row.map(value => {

            let text = String(value ?? '');

            if (/^[\s]*[=+\-@]/.test(text)) {

                text = "'" + text;

            }

            return '"' +

                text.replaceAll('"', '""') +

                '"';

        }).join(',')

    ).join('\r\n');

    const url = URL.createObjectURL(

        new Blob(

            ['\ufeff', csv],

            { type: 'text/csv' }

        )

    );

    const link = document.createElement('a');

    link.href = url;

    link.download =
        'SOC-supplies-' + today() + '.csv';

    link.click();

    setTimeout(
        () => URL.revokeObjectURL(url),
        1000
    );

};


// ============================================================
// INITIAL DISPLAY
// ============================================================

updateView();


// ============================================================
// END OF SOC SUPPLY REQUESTS V1.0.8
// ============================================================
