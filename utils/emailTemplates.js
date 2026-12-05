const escapeHtml = (str = '') =>
  String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const wrapLayout = (title, bodyHtml) => `
  <div style="font-family: 'Plus Jakarta Sans', Arial, sans-serif; background:#F4F5F7; padding:32px 16px; color:#191919;">
    <div style="max-width:560px; margin:0 auto; background:#FFFFFF; border-radius:12px; border:1px solid #E8E8E8; overflow:hidden;">
      <div style="background:#191919; padding:20px 28px; color:#FFFFFF;">
        <span style="font-size:18px; font-weight:700; letter-spacing:-0.02em;">Saylani<span style="color:#299D91;">Hub</span></span>
      </div>
      <div style="padding:28px;">
        <h2 style="margin:0 0 12px; font-size:20px; color:#191919;">${escapeHtml(title)}</h2>
        ${bodyHtml}
      </div>
      <div style="padding:16px 28px; background:#F9FAFB; border-top:1px solid #F3F3F3; font-size:12px; color:#878787;">
        Saylani Mass IT Hub Campus Operations Portal
      </div>
    </div>
  </div>
`;

export const welcomeEmailTemplate = ({ name, role }) => ({
  subject: 'Welcome to SaylaniHub Campus Portal',
  html: wrapLayout(
    `Welcome, ${name}!`,
    `<p style="line-height:1.6; color:#525256;">Your <strong>${escapeHtml(role)}</strong> account on SaylaniHub is ready. You can now report or claim Lost & Found items, submit campus complaints, register for volunteer events, and message campus coordinators in real time.</p>`
  ),
  text: `Welcome to SaylaniHub, ${name}! Your ${role} account is ready.`,
});

export const resetPasswordEmailTemplate = ({ name, resetToken }) => ({
  subject: 'SaylaniHub Password Reset Code',
  html: wrapLayout(
    'Reset Your Password',
    `<p style="line-height:1.6; color:#525256;">Hi ${escapeHtml(name)}, use the reset code below within 30 minutes to set a new password:</p>
     <div style="margin:20px 0; padding:14px 18px; background:#E8F5F3; border-radius:8px; font-family:monospace; font-size:18px; font-weight:700; color:#191919; letter-spacing:2px; text-align:center;">
       ${escapeHtml(resetToken)}
     </div>`
  ),
  text: `Hi ${name}, your SaylaniHub password reset code is: ${resetToken}`,
});

export const complaintStatusEmailTemplate = ({ name, title, status, adminNotes }) => ({
  subject: `Complaint Update: ${title} is now ${status}`,
  html: wrapLayout(
    'Complaint Status Updated',
    `<p style="line-height:1.6; color:#525256;">Hi ${escapeHtml(name)}, your complaint <strong>"${escapeHtml(title)}"</strong> has been updated to <strong style="color:#299D91;">${escapeHtml(status)}</strong>.</p>
     ${adminNotes ? `<p style="line-height:1.6; color:#525256; background:#F4F5F7; padding:12px; border-radius:8px;">Coordinator Note: ${escapeHtml(adminNotes)}</p>` : ''}`
  ),
  text: `Hi ${name}, your complaint "${title}" is now ${status}. ${adminNotes || ''}`,
});

export const lostFoundMatchEmailTemplate = ({ name, itemTitle, matchedTitle, matchedType }) => ({
  subject: `Potential Lost & Found Match for "${itemTitle}"`,
  html: wrapLayout(
    'Possible Item Match Found',
    `<p style="line-height:1.6; color:#525256;">Hi ${escapeHtml(name)}, a newly posted <strong>${escapeHtml(matchedType)}</strong> item (<strong>"${escapeHtml(matchedTitle)}"</strong>) matched keywords with your post <strong>"${escapeHtml(itemTitle)}"</strong>. Open SaylaniHub to inspect the match and message the poster directly.</p>`
  ),
  text: `Hi ${name}, a ${matchedType} item "${matchedTitle}" matched your post "${itemTitle}".`,
});

export const volunteerStatusEmailTemplate = ({ name, event, status }) => ({
  subject: `Volunteer Application Update: ${event}`,
  html: wrapLayout(
    'Volunteer Registration Updated',
    `<p style="line-height:1.6; color:#525256;">Hi ${escapeHtml(name)}, your volunteer registration for <strong>${escapeHtml(event)}</strong> is now <strong style="color:#299D91;">${escapeHtml(status)}</strong>.</p>`
  ),
  text: `Hi ${name}, your volunteer status for ${event} is now ${status}.`,
});
