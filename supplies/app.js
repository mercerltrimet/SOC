
// ============================================================
// SOC SUPPLY REQUESTS V1.0.7
// No anonymous authentication
// Employee submissions without accounts
// Dedicated manager login
// Manager-only deletion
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
    set,
    remove,
    runTransaction,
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


// ============================================================
// CONNECTION STATUS
// This listener is initialized only once.
// ============================================================

function updateControls() {

    $('submit').disabled =
        !connected ||
        !authReady ||
        submitting ||
        signingIn;

    $('managerLogin').disabled =
        signingIn || !authReady;

    $('signInButton').disabled = signingIn;

    $('logout').disabled =
        signingIn ||
        submitting ||
        savingEdit ||
        deleting;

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
// EMPLOYEE AND MANAGER DISPLAY
// ============================================================

function updateView() {

    const manager = isManager();

    $('app').hidden = false;

    $('managerLogin').hidden = manager;
    $('logout').hidden = !manager;
    $('export').hidden = !manager;

    $('identity').textContent = manager

        ? 'Manager Mode — ' +
          auth.currentUser.email

        : 'Employee Access';

    $('identity').classList.toggle(
        'manager-label',
        manager
    );

    const stats = document.querySelector('.stats');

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
    duplicateWarning();

}


// ============================================================
// MANAGER LOGIN PANEL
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


// ============================================================
// MANAGER LOGIN
// ============================================================

$('loginForm').onsubmit = async e => {

    e.preventDefault();

    if (signingIn || !authReady) return;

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

        return msg(
            'Enter your manager email first.'
        );

    }

    try {

        await sendPasswordResetEmail(
            auth,
            email
        );

        msg(
            'If eligible, a password reset email ' +
            'has been requested.'
        );

    } catch (error) {

        msg(
            'Password reset failed: ' +
            error.message
        );

    }

};


// ============================================================
// MANAGER LOGOUT
// Returns directly to employee mode.
// No anonymous authentication.
// ============================================================

$('logout').onclick = async () => {

    if (
        signingIn ||
        submitting ||
        savingEdit ||
        deleting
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


    // EMPLOYEE MODE
    // No Firebase account is created.

    if (!user) {

        authReady = true;

        updateView();

        return;

    }


    // Clear an old anonymous session if one exists.
    // Do not create a replacement session.

    if (user.isAnonymous) {

        try {

            await signOut(auth);

        } catch (error) {

            msg(
                'Unable to clear old session: ' +
                error.message
            );

        }

        return;

    }


    // CHECK EXISTING MANAGER ACCOUNT

    try {

        const snapshot = await get(

            ref(
                db,
                'soc/users/' + user.uid
            )

        );

        if (token !== epoch) return;

        const accountRole =
            snapshot.val()?.role || '';

        if (accountRole !== 'manager') {

            await signOut(auth);

            msg(
                'This account does not have ' +
                'manager permissions.'
            );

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


        // MANAGER LIVE DATABASE LISTENER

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
                duplicateWarning();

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

        role = 'employee';

        updateView();

        try {
            await signOut(auth);
        } catch (logoutError) {
            console.error(logoutError);
        }

        msg(
            'Manager access failed: ' +
            error.message
        );

    }

});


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

    if (other) {

        $('otherItem').focus();

    } else {

        $('otherItem').value = '';

    }

    duplicateWarning();

};

$('otherItem').oninput = duplicateWarning;


// ============================================================
// DUPLICATE WARNING
// Available to managers with access to request history.
// ============================================================

function duplicateWarning() {

    const item = selectedItem();

    const duplicate =
        isManager() &&
        item &&
        records.some(

            r =>
                !r.arrived &&
                norm(r.item) === norm(item)

        );

    $('duplicate').textContent = duplicate

        ? 'An active request for this item already exists.'

        : '';

}


// ============================================================
// SUBMIT SUPPLY REQUEST
// Employees do not require authentication.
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

    const duplicate =
        isManager() &&
        records.some(

            r =>
                !r.arrived &&
                norm(r.item) === norm(item)

        );

    if (
        duplicate &&
        !confirm(
            'This item already has an active request. ' +
            'Submit another?'
        )
    ) return;

    submitting = true;

    updateControls();

    const uid =
        auth.currentUser?.uid || 'guest';

    try {

        const record = push(ref(db, base));

        await set(record, {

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

        });

        $('itemSelect').value = '';

        $('otherItem').value = '';
        $('otherField').hidden = true;
        $('otherItem').required = false;

        $('reason').value = '';
        $('qty').value = '1';
        $('duplicate').textContent = '';

        msg(
            'Supply request saved successfully: ' +
            item
        );

    } catch (error) {

        msg('Save failed: ' + error.message);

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

        (a, b) =>
            a.item.localeCompare(b.item)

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


    // SUPPLY HISTORY

    if (tab === 'history') {

        headers([

            'Item',
            'Last ordered',
            'Last received',
            'Total received'

        ]);

        for (const r of history()) {

            const tr =
                document.createElement('tr');

            [

                r.item,
                r.ordered || '—',
                r.arrived || '—',
                r.quantity

            ].forEach(v => cell(tr, v));

            $('rows').append(tr);

        }

        if (!$('rows').children.length) {

            const tr =
                document.createElement('tr');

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
    // Internal request IDs remain hidden.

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

        const tr =
            document.createElement('tr');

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


        // ORDER / RECEIVE / REOPEN BUTTON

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


        // MANAGER DELETE BUTTON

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


    // EMPTY TABLE

    if (!$('rows').children.length) {

        const tr =
            document.createElement('tr');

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

            String(
                button.dataset.tab === tab
            )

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

    if (savingEdit || deleting) return;

    edit = { ...r };


    // REOPEN RECEIVED REQUEST

    if (r.arrived) {

        if (
            confirm('Reopen this received request?')
        ) {

            saveEdit('');

        } else {

            edit = null;

        }

        return;

    }


    // ORDER OR RECEIVE DATE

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
// ============================================================

async function saveEdit(date) {

    const old = edit;

    if (
        !old ||
        !connected ||
        !loaded ||
        !isManager() ||
        savingEdit ||
        deleting
    ) return;

    savingEdit = true;

    updateControls();

    const uid = auth.currentUser.uid;

    try {

        const result = await runTransaction(

            ref(db, base + '/' + old.id),

            record => {

                if (
                    !record ||
                    record.ordered !== old.ordered ||
                    record.arrived !== old.arrived
                ) return;

                return {

                    ...record,

                    ...(

                        old.arrived

                            ? { arrived: '' }

                            : old.ordered

                                ? { arrived: date }

                                : { ordered: date }

                    ),

                    updatedBy: uid,

                    updatedAt: serverTimestamp()

                };

            },

            { applyLocally: false }

        );

        msg(

            result.committed

                ? 'Request updated successfully.'

                : 'Request changed elsewhere. ' +
                  'Please select it again.'

        );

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
// Permanently removes only the selected record.
// ============================================================

async function deleteRequest(record) {

    if (!isManager()) {

        return msg(
            'Manager access is required.'
        );

    }

    if (!connected || !loaded) {

        return msg(
            'Offline. Unable to delete request.'
        );

    }

    if (deleting || savingEdit) return;

    const confirmed = confirm(

        'PERMANENTLY DELETE REQUEST?\n\n' +

        'Item: ' + record.item + '\n' +

        'Quantity: ' + record.quantity + '\n' +

        'Requested by: ' +
        record.requestedBy + '\n\n' +

        'This request will be removed from ' +
        'all views, archives and supply history.\n\n' +

        'This action cannot be undone.'

    );

    if (!confirmed) return;

    deleting = true;

    updateControls();

    try {

        await remove(

            ref(
                db,
                base + '/' + record.id
            )

        );

        msg(

            'Request deleted: ' +
            record.item

        );

    } catch (error) {

        msg(

            'Delete failed: ' +
            error.message

        );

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
// END OF SOC SUPPLY REQUESTS V1.0.7
// ============================================================
