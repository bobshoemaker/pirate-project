/**
 * Throwaway email services: addresses anyone can make by the dozen, which would let one person make account after
 * account to grief others on shared voyages. A new account can't be made with one (server/accounts.js); an account
 * already made keeps working. Not a complete list, only the services most used; a domain matches its subdomains too.
 */
const DOMAINS = new Set(`
mailinator.com mailinator.net mailinator.org guerrillamail.com guerrillamail.net guerrillamail.org guerrillamail.biz
guerrillamail.de guerrillamailblock.com grr.la sharklasers.com spam4.me pokemail.net 10minutemail.com 10minutemail.net
10minutemail.co.uk 20minutemail.com temp-mail.org temp-mail.io tempmail.com tempmail.net tempmail.dev tempmailo.com
tempmail.plus tempr.email tempail.com throwawaymail.com yopmail.com yopmail.net yopmail.fr cool.fr.nf jetable.fr.nf
nospam.ze.tc nomail.xl.cx mega.zik.dyndns.org moncourrier.fr.nf monemail.fr.nf monmail.fr.nf getnada.com nada.email
dispostable.com maildrop.cc mailnesia.com mailcatch.com trashmail.com trashmail.net trashmail.de trashmail.me
trash-mail.com wegwerfmail.de wegwerfmail.net emailondeck.com fakeinbox.com mintemail.com mohmal.com mytemp.email
getairmail.com dropmail.me emailfake.com fakemail.net burnermail.io spambox.us mailpoof.com inboxkitten.com
mail.tm mail.gw emltmp.com tmpmail.org tmpmail.net tmails.net moakt.com mailsac.com harakirimail.com
discard.email discardmail.com discardmail.de spamgourmet.com 33mail.com anonaddy.me linshiyouxiang.net
`.split(/\s+/).filter(Boolean));

/** Whether an address (already cleaned: lower case, trimmed) is at a throwaway service. */
export function throwaway(email) {
  let domain = String(email || '').split('@')[1] || '';
  while (domain) {
    if (DOMAINS.has(domain)) return true;
    const dot = domain.indexOf('.');
    if (dot < 0) return false;
    domain = domain.slice(dot + 1);
  }
  return false;
}
