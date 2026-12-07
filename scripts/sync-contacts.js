const fetch = require('node-fetch');

async function getAccessToken() {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    const refreshToken = process.env.GOOGLE_REFRESH_TOKEN;

    if (!clientId || !clientSecret || !refreshToken) {
        throw new Error("Variables d'environnement Google manquantes (CLIENT_ID, CLIENT_SECRET ou REFRESH_TOKEN).");
    }

    const params = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token'
    });

    const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString()
    });

    const data = await res.json();
    if (!res.ok || !data.access_token) {
        throw new Error(`Erreur lors du renouvellement du token Google : ${JSON.stringify(data)}`);
    }

    return data.access_token;
}

async function fetchAllContacts(accessToken) {
    let connections = [];
    let pageToken = null;

    do {
        const url = new URL('https://people.googleapis.com/v1/people/me/connections');
        url.searchParams.set('personFields', 'names,organizations,phoneNumbers,emailAddresses,addresses');
        url.searchParams.set('pageSize', '1000');
        if (pageToken) {
            url.searchParams.set('pageToken', pageToken);
        }

        const res = await fetch(url.toString(), {
            headers: { Authorization: `Bearer ${accessToken}` }
        });

        const data = await res.json();
        if (!res.ok) {
            throw new Error(`Erreur Google People API : ${JSON.stringify(data)}`);
        }

        if (Array.isArray(data.connections)) {
            connections = connections.concat(data.connections);
        }

        pageToken = data.nextPageToken || null;
    } while (pageToken);

    return connections.map(person => {
        const primaryName = (person.names && person.names[0]) || {};
        const primaryOrg = (person.organizations && person.organizations[0]) || {};
        const primaryPhone = (person.phoneNumbers && person.phoneNumbers[0]) || {};
        const primaryEmail = (person.emailAddresses && person.emailAddresses[0]) || {};
        const primaryAddress = (person.addresses && person.addresses[0]) || {};

        return {
            name: primaryName.givenName || "",
            lastname: primaryName.familyName || "",
            company: primaryOrg.name || "",
            city: primaryAddress.city || "",
            phone: primaryPhone.value || "",
            email: primaryEmail.value || ""
        };
    }).filter(c => c.name || c.lastname || c.company || c.city || c.phone || c.email);
}

async function sync() {
    const dbUrl = "https://sms-militants-default-rtdb.europe-west1.firebasedatabase.app";

    console.log("Récupération d'un access_token Google...");
    const accessToken = await getAccessToken();

    console.log("Téléchargement des contacts Google...");
    const contacts = await fetchAllContacts(accessToken);

    contacts.sort((a, b) => {
        const nomA = `${a.name} ${a.lastname}`.trim().toLowerCase();
        const nomB = `${b.name} ${b.lastname}`.trim().toLowerCase();
        return nomA.localeCompare(nomB, 'fr');
    });

    console.log(`Envoi de ${contacts.length} contacts vers Firebase (/googleContactsSync.json)...`);
    const firebaseRes = await fetch(`${dbUrl}/googleContactsSync.json`, {
        method: 'PUT',
        body: JSON.stringify(contacts),
        headers: { 'Content-Type': 'application/json' }
    });

    if (!firebaseRes.ok) {
        const errText = await firebaseRes.text();
        throw new Error(`Erreur écriture Firebase : ${firebaseRes.status} - ${errText}`);
    }

    console.log("Synchronisation des contacts terminée avec succès !");
}

sync().catch(err => {
    console.error("Erreur lors de la synchro :", err);
    process.exit(1);
});
