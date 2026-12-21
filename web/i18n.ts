// Keys are the English text. Anything missing here simply shows in English.
export type Lang = 'en' | 'de';
export type Currency = 'USD' | 'EUR';

const DE: Record<string, string> = {
  'Skip to content': 'Zum Inhalt springen', Shop: 'Shop', Help: 'Hilfe', Orders: 'Bestellungen', Admin: 'Verwaltung', Cart: 'Warenkorb',
  'Log in': 'Anmelden', 'Log out': 'Abmelden', 'Sign up': 'Registrieren', Language: 'Sprache', Currency: 'Währung', Home: 'Startseite',
  Main: 'Hauptmenü', Account: 'Konto', Footer: 'Fußzeile', 'For testers': 'Für Tester', Breadcrumb: 'Brotkrumen', Pages: 'Seiten',
  'Loading…': 'Wird geladen…', 'Try again': 'Erneut versuchen', Previous: 'Zurück', Next: 'Weiter', 'Page {page} of {last}': 'Seite {page} von {last}',
  'No reviews yet': 'Noch keine Bewertungen', '{value} out of 5': '{value} von 5', 'Out of stock': 'Ausverkauft', '{n} in stock': '{n} auf Lager',
  'Log in first': 'Bitte zuerst anmelden', 'You need an account to see this page.': 'Für diese Seite brauchen Sie ein Konto.',
  'Page not found': 'Seite nicht gefunden', 'There is nothing at this address.': 'Unter dieser Adresse gibt es nichts.', 'Go to the shop': 'Zum Shop',

  'Tools and supplies for home and workshop': 'Werkzeug und Material für Haus und Werkstatt', 'Search products': 'Produkte suchen', Search: 'Suchen',
  Categories: 'Kategorien', 'New in': 'Neu eingetroffen', 'See all products': 'Alle Produkte ansehen', Category: 'Kategorie', 'All categories': 'Alle Kategorien',
  'Hand tools': 'Handwerkzeug', Fixings: 'Befestigung', Paint: 'Farbe', Garden: 'Garten', Storage: 'Aufbewahrung',
  'Sort by': 'Sortieren nach', Featured: 'Empfohlen', Name: 'Name', 'Price, low to high': 'Preis aufsteigend', 'Price, high to low': 'Preis absteigend', Newest: 'Neueste',
  'In stock only': 'Nur auf Lager', '{n} product': '{n} Produkt', '{n} products': '{n} Produkte', Results: 'Ergebnisse',
  'Nothing matches these filters. Try a shorter search or another category.': 'Keine Treffer. Versuchen Sie einen kürzeren Suchbegriff oder eine andere Kategorie.',

  Quantity: 'Menge', 'Add to cart': 'In den Warenkorb', 'In your cart.': 'Im Warenkorb.', 'View cart': 'Warenkorb ansehen', Reviews: 'Bewertungen',
  Rating: 'Bewertung', 'Your review': 'Ihre Bewertung', 'Post review': 'Bewertung senden', 'Log in to write a review.': 'Melden Sie sich an, um eine Bewertung zu schreiben.',

  'Your cart is empty.': 'Ihr Warenkorb ist leer.', Product: 'Produkt', Price: 'Preis', Total: 'Gesamt', Remove: 'Entfernen', 'Remove {name}': '{name} entfernen',
  'Quantity of {name}': 'Menge von {name}', 'Check out': 'Zur Kasse', Subtotal: 'Zwischensumme', Discount: 'Rabatt', Delivery: 'Lieferung', Free: 'Kostenlos',
  Checkout: 'Kasse', Address: 'Adresse', Payment: 'Zahlung', Review: 'Prüfen', 'Full name': 'Vollständiger Name', City: 'Stadt', Postcode: 'Postleitzahl', 'Deliver to': 'Liefergebiet',
  Mainland: 'Festland', Islands: 'Inseln', International: 'International', 'Continue to payment': 'Weiter zur Zahlung', 'Continue to review': 'Weiter zur Prüfung',
  'Payment is fake. Use 4242 4242 4242 4242 to pay, or 4000 0000 0000 0002 to be declined.': 'Die Zahlung ist nur simuliert. 4242 4242 4242 4242 wird angenommen, 4000 0000 0000 0002 abgelehnt.',
  'Card number': 'Kartennummer', Expiry: 'Gültig bis', 'Security code': 'Prüfnummer', 'Discount code': 'Rabattcode', 'Apply code': 'Code einlösen', 'Place order': 'Jetzt kaufen',
  'Deliver to {address}. Pay with the card ending {digits}.': 'Lieferung an {address}. Zahlung mit der Karte, die auf {digits} endet.', 'Back to {step}': 'Zurück zu: {step}',
  Order: 'Bestellung', 'Order {id}': 'Bestellung {id}', Date: 'Datum', Status: 'Status', paid: 'bezahlt', shipped: 'versandt', delivered: 'zugestellt', cancelled: 'storniert',
  'You have no orders yet.': 'Sie haben noch keine Bestellungen.', 'Placed {date}. Status:': 'Bestellt am {date}. Status:', 'Delivery address': 'Lieferadresse',
  'This page updates when the status changes.': 'Diese Seite aktualisiert sich, wenn sich der Status ändert.', 'Live updates are off. Reload to see changes.': 'Keine Live-Aktualisierung. Laden Sie die Seite neu.',

  Email: 'E-Mail', Password: 'Passwort', 'New password': 'Neues Passwort', 'At least 8 characters.': 'Mindestens 8 Zeichen.', 'Two-factor code': 'Bestätigungscode',
  'Six digits from your authenticator app.': 'Sechs Ziffern aus Ihrer Authenticator-App.', 'Forgot your password?': 'Passwort vergessen?', 'New here?': 'Neu hier?',
  'Create account': 'Konto erstellen', 'Check your email': 'Prüfen Sie Ihre E-Mails', 'We sent a confirmation link to {email}.': 'Wir haben einen Bestätigungslink an {email} gesendet.',
  'If that address has an account, we sent it a link.': 'Falls es ein Konto mit dieser Adresse gibt, haben wir einen Link gesendet.', 'Open the local inbox': 'Lokales Postfach öffnen',
  'Confirm email': 'E-Mail bestätigen', 'Confirming…': 'Wird bestätigt…', 'Email confirmed': 'E-Mail bestätigt', 'You can log in now.': 'Sie können sich jetzt anmelden.', 'Email not confirmed': 'E-Mail nicht bestätigt',
  'Reset your password': 'Passwort zurücksetzen', 'Email me a link': 'Link senden', 'Choose a new password': 'Neues Passwort wählen', 'Save password': 'Passwort speichern', 'Password changed': 'Passwort geändert',
  Save: 'Speichern', 'Saved.': 'Gespeichert.', 'Two-factor login': 'Zwei-Faktor-Anmeldung', 'On. You need a code each time you log in.': 'Aktiv. Bei jeder Anmeldung brauchen Sie einen Code.',
  'Off. Turn it on to ask for a code from an authenticator app at login.': 'Inaktiv. Aktivieren Sie sie, um bei der Anmeldung einen Code aus einer Authenticator-App abzufragen.',
  'Set up': 'Einrichten', 'Turn on': 'Aktivieren', 'Turn off': 'Deaktivieren', 'Add this key to your authenticator app, then enter the code it shows:': 'Fügen Sie diesen Schlüssel Ihrer Authenticator-App hinzu und geben Sie den angezeigten Code ein:',

  'How do I pay?': 'Wie bezahle ich?', 'By card at checkout. Payment is fake, and the checkout page lists the card numbers to use.': 'Mit Karte an der Kasse. Die Zahlung ist simuliert, und die Kasse nennt die passenden Kartennummern.',
  'What does delivery cost?': 'Was kostet die Lieferung?', 'It depends on where you live and what you spend. The cost is shown before you pay.': 'Das hängt von Wohnort und Bestellwert ab. Die Kosten sehen Sie vor dem Bezahlen.',
  'Where is my order?': 'Wo ist meine Bestellung?', 'Open Orders and choose the order. Its page updates by itself when the status changes.': 'Öffnen Sie Bestellungen und wählen Sie die Bestellung. Die Seite aktualisiert sich von selbst.',
  'Can I cancel an order?': 'Kann ich stornieren?', 'An admin can cancel an order until it ships. The items go back into stock.': 'Ein Administrator kann bis zum Versand stornieren. Die Artikel gehen zurück ins Lager.',
  'I did not get an email.': 'Ich habe keine E-Mail erhalten.', 'Every email goes to the local inbox, linked at the bottom of each page.': 'Alle E-Mails landen im lokalen Postfach, das unten auf jeder Seite verlinkt ist.',
};

/** Server messages by their error code. */
const DE_ERRORS: Record<string, string> = {
  network: 'Der Shop ist nicht erreichbar. Prüfen Sie Ihre Verbindung und versuchen Sie es erneut.', internal: 'Bei uns ist ein Fehler aufgetreten. Versuchen Sie es erneut.',
  unknown: 'Etwas ist schiefgegangen. Versuchen Sie es erneut.', validation: 'Bitte prüfen Sie Ihre Eingaben.', invalid_credentials: 'E-Mail oder Passwort ist falsch.',
  email_not_confirmed: 'Bestätigen Sie zuerst Ihre E-Mail-Adresse. Wir haben Ihnen einen Link gesendet.', email_taken: 'Mit dieser E-Mail-Adresse gibt es bereits ein Konto.',
  too_many_attempts: 'Zu viele Versuche. Warten Sie eine Minute.', two_factor_required: 'Geben Sie den sechsstelligen Code aus Ihrer Authenticator-App ein.', invalid_code: 'Der Code ist falsch oder wurde schon benutzt.',
  invalid_link: 'Dieser Link ist abgelaufen oder wurde schon benutzt.', out_of_stock: 'Davon ist nicht genug auf Lager.', empty_cart: 'Ihr Warenkorb ist leer.', card_declined: 'Ihre Karte wurde abgelehnt.',
  invalid_discount: 'Dieser Rabattcode ist ungültig.', discount_min_spend: 'Für diesen Rabattcode ist Ihr Bestellwert zu niedrig.', not_found: 'Das gibt es nicht.', csrf: 'Ihre Sitzung ist veraltet. Laden Sie die Seite neu.',
};

export function translate(lang: Lang, text: string, values: Record<string, string | number> = {}) {
  const template = lang === 'de' ? DE[text] ?? text : text;
  return template.replace(/\{(\w+)\}/g, (_, key) => String(values[key]));
}

export function translateError(lang: Lang, error: Error & { code?: string }) {
  return (lang === 'de' && error.code && DE_ERRORS[error.code]) || error.message;
}
