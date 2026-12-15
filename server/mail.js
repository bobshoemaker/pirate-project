/**
 * Sending the sign-in codes (server/accounts.js).
 *
 * With RESEND_API_KEY set, mail goes out through Resend (https://resend.com), from MAIL_FROM (for example
 * "Pirate Project <captains@yourdomain.com>", an address on a domain verified with Resend). Without it nothing is
 * sent: the code is printed in the server's console instead, which is enough to try accounts out locally.
 */

/** The code's email: a subject, and the message as plain text and as HTML. purpose: 'signin' or 'delete'. */
export function codeMail(code, purpose = 'signin', known = true) {
  const what = purpose === 'delete' ? 'delete your Pirate Project account' : known ? 'sign in to Pirate Project' : 'create your Pirate Project account';
  const warn = purpose === 'delete'
    ? 'Entering it deletes your account and your captain for good: their ships, gold and shipyard.'
    : 'If you did not ask for it, you can ignore this email: nobody can sign in without the code.';
  const text = `Your code to ${what} is ${code}.\n\nIt works for 10 minutes. ${warn}\n`;
  const html = `<div style="font:16px/1.5 Georgia,serif;color:#2b1d10;max-width:30em">`
    + `<p>Your code to ${what} is</p><p style="font:bold 32px/1 ui-monospace,monospace;letter-spacing:0.2em;color:#8a2416">${code}</p>`
    + `<p>It works for 10 minutes. ${warn}</p></div>`;
  return { subject: `${code} is your Pirate Project code`, text, html };
}

/**
 * A mailer: send({ to, subject, text, html }) resolves true when the mail was handed over (or printed). opts lets a
 * test give its own key, sender, fetch and log.
 */
export function mailer({ apiKey = process.env.RESEND_API_KEY, from = process.env.MAIL_FROM, fetch = globalThis.fetch, log = console.log } = {}) {
  if (!apiKey) {
    return {
      live: false,
      async send({ to, subject }) { log(`[mail] (no RESEND_API_KEY: not sent) To ${to}: ${subject}`); return true; },
    };
  }
  if (!from) throw new Error('MAIL_FROM must be set with RESEND_API_KEY, e.g. "Pirate Project <captains@yourdomain.com>"');
  return {
    live: true,
    async send({ to, subject, text, html }) {
      try {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({ from, to: [to], subject, text, html }),
        });
        if (!res.ok) log(`[mail] Resend refused the mail: ${res.status} ${await res.text().catch(() => '')}`.slice(0, 300));
        return res.ok;
      } catch (e) {
        log(`[mail] Could not reach Resend: ${e.message}`);
        return false;
      }
    },
  };
}
