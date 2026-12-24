// Keys are the English text. Anything missing here simply shows in English.
import { AR, AR_ERRORS } from './i18n-ar.ts';

export type Lang = 'en' | 'de' | 'ar';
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

  Menu: 'Menü', 'Order summary': 'Bestellübersicht', 'Your cart is empty.': 'Ihr Warenkorb ist leer.', Product: 'Produkt', Price: 'Preis', Total: 'Gesamt', Remove: 'Entfernen', 'Remove {name}': '{name} entfernen',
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

  Support: 'Kundendienst', 'Write to us here. Answers appear on this page.': 'Schreiben Sie uns hier. Antworten erscheinen auf dieser Seite.', Messages: 'Nachrichten', Message: 'Nachricht', Send: 'Senden',
  'No messages yet.': 'Noch keine Nachrichten.', 'Reconnecting…': 'Verbindung wird wiederhergestellt…', 'Continue with Pretend ID': 'Weiter mit Pretend ID',
  'The sign-in did not start in this browser. Try again.': 'Die Anmeldung wurde nicht in diesem Browser gestartet. Versuchen Sie es erneut.', 'Sign-in was cancelled.': 'Die Anmeldung wurde abgebrochen.',
  'The sign-in service gave no valid answer. Try again.': 'Der Anmeldedienst hat keine gültige Antwort gegeben. Versuchen Sie es erneut.', "Your email address is not verified there, so we can't use it.": 'Ihre E-Mail-Adresse ist dort nicht bestätigt, daher können wir sie nicht verwenden.',
  'This account uses two-factor login. Log in with your password.': 'Dieses Konto nutzt die Zwei-Faktor-Anmeldung. Melden Sie sich mit Ihrem Passwort an.',
  'Discount codes': 'Rabattcodes', 'Separate several codes with commas.': 'Mehrere Codes mit Kommas trennen.', 'Your items are held for {time}.': 'Ihre Artikel sind noch {time} für Sie reserviert.',
  'Your items are no longer held.': 'Ihre Artikel sind nicht mehr reserviert.', 'Hold them again': 'Erneut reservieren', pending: 'ausstehend', 'payment failed': 'Zahlung fehlgeschlagen',
  'Your bank has not answered yet. This can take a minute.': 'Ihre Bank hat noch nicht geantwortet. Das kann eine Minute dauern.', 'Your payment did not go through. The items are back in your cart.': 'Ihre Zahlung ist fehlgeschlagen. Die Artikel liegen wieder im Warenkorb.',
  'Paid back: {amount}': 'Erstattet: {amount}', Returns: 'Rücksendungen', 'Ask to return': 'Rücksendung anfragen', Reason: 'Grund', 'Choose at least one item to return.': 'Wählen Sie mindestens einen Artikel aus.',
  requested: 'angefragt', approved: 'genehmigt', rejected: 'abgelehnt', 'Work offline': 'Offline nutzen', 'Your offline cart changes are saved.': 'Ihre Offline-Änderungen am Warenkorb sind gespeichert.',
  'Offline changes waiting to be saved: {n}': 'Offline-Änderungen, die noch gespeichert werden: {n}',
  Suggestions: 'Vorschläge', 'Added {name} to your cart.': '{name} liegt im Warenkorb.', 'Thank you for your review.': 'Danke für Ihre Bewertung.',
  'Delivery slot': 'Lieferzeitfenster', 'Any time': 'Beliebige Zeit', '{n} left': 'noch {n}', 'UK time': 'britische Zeit', 'Not for international delivery.': 'Nicht für internationale Lieferungen.',
  'Download invoice (PDF)': 'Rechnung herunterladen (PDF)', 'Everything for your workshop, delivered': 'Alles für Ihre Werkstatt, direkt geliefert', 'Shop the range': 'Zum Sortiment',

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
  discount_not_combinable: 'Einer dieser Codes lässt sich nicht kombinieren.', discount_first_order: 'Dieser Code gilt nur für die erste Bestellung.', too_many_codes: 'Zu viele Rabattcodes.', insufficient_funds: 'Ihre Karte ist nicht ausreichend gedeckt.',
  return_closed: 'Die Rückgabefrist ist abgelaufen.', not_delivered: 'Rücksendungen sind erst nach der Zustellung möglich.', too_many_returned: 'So viele können Sie nicht zurücksenden.',
  slot_full: 'Dieses Lieferzeitfenster ist gerade voll geworden. Wählen Sie ein anderes.', invalid_slot: 'Dieses Lieferzeitfenster wird nicht angeboten.', no_slots_abroad: 'Lieferzeitfenster gibt es nur im Inland.',
  no_invoice: 'Eine Rechnung gibt es erst nach der Zahlung.', unknown_email: 'Kein Konto nutzt diese E-Mail-Adresse.', invalid_search: 'Suchen Sie nur mit Buchstaben, Zahlen und Leerzeichen.',
  invalid_discount: 'Dieser Rabattcode ist ungültig.', discount_min_spend: 'Für diesen Rabattcode ist Ihr Bestellwert zu niedrig.', not_found: 'Das gibt es nicht.', csrf: 'Ihre Sitzung ist veraltet. Laden Sie die Seite neu.',
};

export function translate(lang: Lang, text: string, values: Record<string, string | number> = {}) {
  const template = (lang === 'de' ? DE[text] : lang === 'ar' ? AR[text] : undefined) ?? text;
  return template.replace(/\{(\w+)\}/g, (_, key) => String(values[key]));
}

export function translateError(lang: Lang, error: Error & { code?: string }) {
  const errors = lang === 'de' ? DE_ERRORS : lang === 'ar' ? AR_ERRORS : {};
  return (error.code && errors[error.code]) || error.message;
}
