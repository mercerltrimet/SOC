
// ============================================================
// SOC SUPPLY REQUESTS V1.0.4
// Anonymous employee access
// Manager-only login
// Preset supplies and custom items
// ============================================================

import {
    initializeApp
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';

import {
    getAuth,
    signInAnonymously,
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
let role = '';
let tab = 'active';
let connected = false;
let loaded = false;
let unsubs = [];
let edit = null;
let epoch = 0;
let submitting = false;
let signingIn = false;
let savingEdit = false;

const status = r =>
    r.arrived
        ? 'Received'
        : r.ordered
            ? 'Ordered'
            : 'Pending';


// ============================================================
// CONNECTION STATUS
// ============================================================

function updateControls() {

    $('submit').disabled =
        !connected ||
        !loaded ||
        !role ||
        submitting ||
        signingIn;

    $('connection').textContent = connected
        ? loaded
            ? '● Live connection'
            : 'Loading requests...'
        : '○ Connecting — saving disabled';

    $('managerLogin').disabled = signingIn;
    $('logout').disabled = signingIn;
    $('signInButton').disabled = signingIn;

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
// MANAGER AUTHENTICATION
// ============================================================

$('loginForm').onsubmit = async e => {

    e.preventDefault();

    if (signingIn) return;

    signingIn = true;

    updateControls();

    const email = $('email').value.trim();
    const password = $('password').value;

    try {

        msg('Signing in...');

        await signInWithEmailAndPassword(
            auth,
            email,
            password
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
            'If the account is eligible, ' +
            'a password reset email has been requested.'
        );

    } catch (error) {

        msg('Password reset failed: ' + error.message);

    }

};


// ============================================================
// MANAGER LOGOUT
// Returns automatically to employee mode.
// ============================================================

$('logout').onclick = async () => {

    if (signingIn) return;

    try {

        $('login').hidden = true;
        $('password').value = '';

        await signOut(auth);

    } catch (error) {

        msg('Logout failed: ' + error.message);

    }

};


// ============================================================
// AUTHENTICATION AND USER PERMISSIONS
// ============================================================

onAuthStateChanged(auth, async user => {

    const token = ++epoch;

    unsubs.forEach(stop => stop());

    unsubs = [];
    role = '';
    records = [];
    connected = false;
    loaded = false;
    edit = null;

    $('identity').textContent = 'Connecting...';
    $('identity').classList.remove('manager-label');

    $('managerLogin').hidden = false;
    $('logout').hidden = true;
    $('export').hidden = true;

    if ($('edit').open) {
        $('edit').close();
    }

    updateControls();
    render();


    // No existing session:
    // Automatically create an anonymous employee session.

   
if (!user) {

    const cooldownKey = 'soc_guest_cooldown';
    const cooldownTime = 15 * 60 * 1000;

    let retryAfter = 0;

    try {
        retryAfter = Number(
            localStorage.getItem(cooldownKey) || 0
        );
    } catch (error) {
        console.warn(error);
    }

    $('identity').textContent = 'Employee Access';

    if (Date.now() < retryAfter) {

        $('connection').textContent =
            'Temporarily disconnected';

        msg(
            'Firebase has temporarily limited new ' +
            'employee connections. Please try again later. ' +
            'Manager Login is still available.'
        );

        return;
    }

    if (window.socGuestConnecting) {
        return;
    }

    window.socGuestConnecting = true;

    try {

        $('connection').textContent =
            'Connecting employee session...';

        await signInAnonymously(auth);

        try {
            localStorage.removeItem(cooldownKey);
        } catch (error) {
            console.warn(error);
        }

    } catch (error) {

        console.error(
            'Employee authentication failed:',
            error
        );

        if (token === epoch) {

            $('connection').textContent =
                'Employee connection unavailable';

            if (
                error.code === 'auth/too-many-requests'
            ) {

                try {
                    localStorage.setItem(
                        cooldownKey,
                        String(
                            Date.now() + cooldownTime
                        )
                    );
                } catch (storageError) {
                    console.warn(storageError);
                }

                msg(
                    'Firebase is temporarily limiting ' +
                    'employee connections. Please try ' +
                    'again later. Manager Login remains ' +
                    'available.'
                );

            } else {

                msg(
                    'Employee connection failed: ' +
                    error.message
                );

            }

        }

    } finally {

        window.socGuestConnecting = false;

    }

    return;

}


    try {

        // Anonymous users receive employee access.

        if (user.isAnonymous) {

            role = 'employee';

        } else {

            // Existing registered users retain their roles.

            const snap = await get(
                ref(db, 'soc/users/' + user.uid)
            );

            if (token !== epoch) return;

            role = snap.val()?.role || '';

        }


        if (!['employee', 'manager'].includes(role)) {

            await signOut(auth);

            msg('This account has no authorized role.');

            return;

        }


        if (token !== epoch) return;


        // MANAGER VIEW

        if (role === 'manager') {

            $('identity').textContent =
                'Manager Mode — ' + user.email;

            $('identity').classList.add(
                'manager-label'
            );

            $('managerLogin').hidden = true;
            $('logout').hidden = false;
            $('export').hidden = false;
            $('login').hidden = true;

        } else {

            // STANDARD EMPLOYEE VIEW

            $('identity').textContent =
                'Employee Access';

            $('managerLogin').hidden = false;
            $('logout').hidden = true;
            $('export').hidden = true;

        }

        if (!user.isAnonymous && !$('name').value) {

            $('name').value =
                user.email?.split('@')[0] || '';

        }

        msg('');


        // LIVE FIREBASE CONNECTION

        unsubs.push(

            onValue(
                ref(db, '.info/connected'),
                snap => {

                    if (token !== epoch) return;

                    connected = snap.val() === true;

                    updateControls();

                }
            )

        );


        // LIVE SUPPLY REQUESTS

        unsubs.push(

            onValue(
                ref(db, base),

                snap => {

                    if (token !== epoch) return;

                    records = Object.entries(
                        snap.val() || {}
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

                    loaded = false;
                    records = [];

                    updateControls();
                    render();

                    msg(
                        'Database read failed: ' +
                        error.message
                    );

                }
            )

        );

    } catch (error) {

        if (token !== epoch) return;

        role = '';
        updateControls();

        msg('Access failed: ' + error.message);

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
// DUPLICATE REQUEST WARNING
// ============================================================

function duplicateWarning() {

    const item = selectedItem();

    const duplicate = item && records.some(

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
// ============================================================

$('requestForm').onsubmit = async e => {

    e.preventDefault();

    if (
        !connected ||
        !loaded ||
        !role ||
        submitting ||
        signingIn ||
        !auth.currentUser
    ) return;

    const item = selectedItem();

    const name = $('name').value.trim();

    const reason = $('reason').value.trim();

    const quantity = Number($('qty').value);

    if (!item || !name || !reason) {

        return msg('Please complete all fields.');

    }

    if (
        !Number.isInteger(quantity) ||
        quantity < 1 ||
        quantity > 100000
    ) {

        return msg('Enter a valid quantity.');

    }

    const duplicate = records.some(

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

    const uid = auth.currentUser.uid;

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


        // Clear form after successful save.
        // Keep the employee name populated.

        $('itemSelect').value = '';
        $('otherItem').value = '';
        $('otherField').hidden = true;
        $('otherItem').required = false;

        $('reason').value = '';
        $('qty').value = '1';
        $('duplicate').textContent = '';

        msg('Supply request saved successfully.');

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

            value.quantity += r.quantity;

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

    $('pending').textContent = records.filter(

        r => !r.ordered && !r.arrived

    ).length;

    $('ordered').textContent = records.filter(

        r => r.ordered && !r.arrived

    ).length;

    $('received').textContent = records.filter(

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
    // Internal Request IDs are not displayed.

    headers([

        'Date requested',
        'Requested by',
        'Item description',
        'Quantity',
        'Reason for request',
        'Date ordered',
        'Date arrived',
        'Status',

        ...(role === 'manager'
            ? ['Action']
            : [])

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


        // MANAGER-ONLY CONTROLS

        if (role === 'manager') {

            const td = cell(tr, '');

            const button =
                document.createElement('button');

            button.textContent = r.arrived

                ? 'Reopen'

                : r.ordered

                    ? 'Receive'

                    : 'Order';

            button.onclick = () => startEdit(r);

            td.append(button);

        }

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

        td.colSpan =
            role === 'manager' ? 9 : 8;

        $('rows').append(tr);

    }

}


// ============================================================
// APPLICATION TABS
// ============================================================

$('tabs').onclick = e => {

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

    if (role !== 'manager') return;

    if (!connected || !loaded) {

        return msg(
            'Offline. Try again when connected.'
        );

    }

    if (savingEdit) return;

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
        role !== 'manager' ||
        !auth.currentUser ||
        savingEdit
    ) return;

    savingEdit = true;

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

                ? 'Request updated.'

                : 'Request changed elsewhere. ' +
                  'Please select it again.'

        );

    } catch (error) {

        msg('Update failed: ' + error.message);

    } finally {

        savingEdit = false;

        edit = null;

    }

}


// ============================================================
// MANAGER CSV EXPORT
// ============================================================

$('export').onclick = () => {

    if (role !== 'manager') return;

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
// END OF SOC SUPPLY REQUESTS V1.0.4
// ============================================================
