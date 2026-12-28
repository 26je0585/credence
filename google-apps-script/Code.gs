
const SECRET_PROPERTY = "CREDENCE_SHARED_SECRET";

function doPost(e) {
  try {
    const properties = PropertiesService.getScriptProperties();
    const expectedSecret = properties.getProperty(SECRET_PROPERTY);

    if (!expectedSecret) {
      return jsonResponse({
        success: false,
        error: "Email service is not configured."
      });
    }

    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse({
        success: false,
        error: "Missing request data."
      });
    }

    const data = JSON.parse(e.postData.contents);

    if (data.secret !== expectedSecret) {
      return jsonResponse({
        success: false,
        error: "Unauthorized request."
      });
    }

    const action = String(
      data.action || data.emailType || "registration_confirmation"
    );

    // The application checks Gmail quota through this authenticated action.
    // This response does not send an email or consume the daily quota.
    if (action === "quota_status") {
      return jsonResponse({
        success: true,
        remainingRecipients: MailApp.getRemainingDailyQuota()
      });
    }

    const supportedActions = [
      "registration_confirmation",
      "participant_ticket",
      "checkin_confirmation",
      "certificate_delivery",
      "staff_invitation",
      "staff_assignment"
    ];

    if (supportedActions.indexOf(action) === -1) {
      return jsonResponse({
        success: false,
        error: "Unknown email action."
      });
    }

    // Refuse email sends before calling MailApp when the account has no
    // remaining daily recipients. The same MailApp service is used to send.
    const remainingRecipients = MailApp.getRemainingDailyQuota();
    if (remainingRecipients < 1) {
      return jsonResponse({
        success: false,
        error: "Daily Gmail recipient quota is exhausted.",
        remainingRecipients: remainingRecipients
      });
    }

    if (
      action === "registration_confirmation" ||
      action === "participant_ticket"
    ) {
      return sendRegistrationEmail(data);
    }

    if (action === "checkin_confirmation") {
      return sendCheckInConfirmationEmail(data);
    }

    if (action === "certificate_delivery") {
      return sendCertificateEmail(data);
    }

    if (action === "staff_invitation") {
      return sendStaffInvitationEmail(data);
    }

    if (action === "staff_assignment") {
      return sendStaffAssignmentEmail(data);
    }

  } catch (error) {
    console.error("Email service request failed.");

    return jsonResponse({
      success: false,
      error: "Unable to send the email."
    });
  }
}


// PARTICIPANT REGISTRATION EMAIL
function sendRegistrationEmail(data) {
  const recipient = String(data.to || "").trim();
  const attendeeName = String(data.attendeeName || "").trim();
  const eventTitle = String(data.eventTitle || "").trim();
  const eventDate = String(data.eventDate || "").trim();
  const venue = String(data.venue || "To be announced").trim();
  const ticketCode = String(data.ticketCode || "").trim();
  const qrBase64 = String(data.qrBase64 || "");

  if (
    !isValidEmail(recipient) ||
    !attendeeName ||
    !eventTitle ||
    !ticketCode ||
    !qrBase64
  ) {
    return jsonResponse({
      success: false,
      error: "Invalid registration email request."
    });
  }

  if (qrBase64.length > 2000000) {
    return jsonResponse({
      success: false,
      error: "QR image is too large."
    });
  }

  const safeName = escapeHtml(attendeeName);
  const safeTitle = escapeHtml(eventTitle);
  const safeDate = escapeHtml(eventDate);
  const safeVenue = escapeHtml(venue);
  const safeTicketCode = escapeHtml(ticketCode);

  const qrBlob = Utilities.newBlob(
    Utilities.base64Decode(qrBase64),
    "image/png",
    "credence-ticket.png"
  );

  const subject = "Registration confirmed: " + eventTitle;

  const htmlBody = `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#172033;">
      <h1 style="color:#2563eb;">Registration confirmed!</h1>
      <p>Hello ${safeName},</p>
      <p>Your registration for <strong>${safeTitle}</strong> was successful.</p>

      <h2>Event details</h2>
      <p><strong>Date:</strong> ${safeDate}</p>
      <p><strong>Venue:</strong> ${safeVenue}</p>

      <h2>Your entry ticket</h2>
      <p>Keep this QR code ready when attending the event.</p>

      <div style="text-align:center;margin:24px 0;">
        <img src="cid:ticketQrImage"
             alt="Credence ticket QR code"
             width="280" height="280">
      </div>

      <p><strong>Ticket code:</strong></p>
      <p style="font-family:monospace;word-break:break-all;">
        ${safeTicketCode}
      </p>

      <p>Keep this email safe. We look forward to seeing you!</p>
      <p>— Team Credence</p>
    </div>
  `;

  MailApp.sendEmail({
    to: recipient,
    subject: subject,
    body:
      "Hello " + attendeeName +
      ", your registration for " + eventTitle +
      " was successful. Ticket code: " + ticketCode,
    htmlBody: htmlBody,
    name: "Credence Student Project",
    inlineImages: {
      ticketQrImage: qrBlob
    }
  });

  return jsonResponse({
    success: true,
    message: "Registration email sent."
  });
}


// PARTICIPANT CHECK-IN CONFIRMATION EMAIL
function sendCheckInConfirmationEmail(data) {
  const recipient = String(data.to || "").trim();
  const attendeeName = String(data.attendeeName || "").trim();
  const eventTitle = String(data.eventTitle || "").trim();
  const eventDate = String(data.eventDate || "").trim();
  const venue = String(data.venue || "To be announced").trim();
  const checkInTime = String(data.checkInTime || "").trim();
  const confirmationUrl = String(data.confirmationUrl || "").trim();
  const disputeUrl = String(data.disputeUrl || "").trim();

  const validConfirmationUrl =
    /^https:\/\/[a-z0-9.-]+(?::\d+)?\/check-in\/verify\?token=[a-f0-9]{64}&choice=confirmed$/i.test(confirmationUrl);
  const validDisputeUrl =
    /^https:\/\/[a-z0-9.-]+(?::\d+)?\/check-in\/verify\?token=[a-f0-9]{64}&choice=disputed$/i.test(disputeUrl);

  if (
    !isValidEmail(recipient) ||
    !attendeeName ||
    !eventTitle ||
    !checkInTime ||
    !validConfirmationUrl ||
    !validDisputeUrl
  ) {
    return jsonResponse({
      success: false,
      error: "Invalid check-in confirmation email request."
    });
  }

  const safeName = escapeHtml(attendeeName);
  const safeTitle = escapeHtml(eventTitle);
  const safeDate = escapeHtml(eventDate);
  const safeVenue = escapeHtml(venue);
  const safeCheckInTime = escapeHtml(checkInTime);
  const safeConfirmationUrl = escapeHtml(confirmationUrl);
  const safeDisputeUrl = escapeHtml(disputeUrl);

  const subject = "Please confirm your check-in: " + eventTitle;

  const htmlBody = `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#172033;">
      <div style="background:#16a34a;color:white;padding:22px;border-radius:10px 10px 0 0;text-align:center;">
        <h1 style="margin:0;">Check-in successful!</h1>
      </div>

      <div style="padding:24px;border:1px solid #e5e7eb;border-radius:0 0 10px 10px;">
        <p>Hello ${safeName},</p>

        <p>
          Event staff recorded a check-in for
          <strong>${safeTitle}</strong> on your registration.
        </p>

        <div style="background:#f0fdf4;border:1px solid #bbf7d0;padding:16px;border-radius:8px;margin:20px 0;">
          <h2 style="color:#15803d;margin-top:0;">Check-in recorded</h2>
          <p><strong>Status:</strong> Successfully checked in</p>
          <p><strong>Check-in time:</strong> ${safeCheckInTime}</p>
        </div>

        <h2>Event details</h2>
        <p><strong>Event:</strong> ${safeTitle}</p>
        <p><strong>Date:</strong> ${safeDate}</p>
        <p><strong>Venue:</strong> ${safeVenue}</p>

        <p>
          Please confirm whether you personally checked in. Opening either
          button will only open a confirmation page; your response is recorded
          only after you confirm it on that page.
        </p>

        <div style="margin:24px 0;text-align:center;">
          <a href="${safeConfirmationUrl}"
             style="display:inline-block;background:#16a34a;color:#ffffff;
                    padding:14px 22px;text-decoration:none;border-radius:8px;
                    font-weight:bold;margin:6px;">
            Yes, it was me
          </a>
          <a href="${safeDisputeUrl}"
             style="display:inline-block;background:#b91c1c;color:#ffffff;
                    padding:14px 22px;text-decoration:none;border-radius:8px;
                    font-weight:bold;margin:6px;">
            No, it wasn't me
          </a>
        </div>

        <p style="font-size:13px;color:#475569;">
          If you do not respond, your attendance remains recorded as accepted.
          If you report that this was not you, staff and the event organizer
          will be alerted to review it. Your attendance is not automatically
          cancelled.
        </p>

        <p>Thank you for participating!</p>
        <p>— Team Credence</p>
      </div>
    </div>
  `;

  MailApp.sendEmail({
    to: recipient,
    subject: subject,
    body:
      "Hello " + attendeeName +
      ", event staff recorded a check-in for " + eventTitle +
      ". Check-in time: " + checkInTime +
      ". Confirm whether it was you: " + confirmationUrl +
      " | Report that it was not you: " + disputeUrl +
      ". No response leaves attendance unchanged.",
    htmlBody: htmlBody,
    name: "Credence Student Project"
  });

  return jsonResponse({
    success: true,
    message: "Check-in confirmation email sent."
  });
}


// CERTIFICATE EMAIL WITH PDF ATTACHMENT
function sendCertificateEmail(data) {
  const recipient = String(data.to || "").trim();
  const attendeeName = String(data.attendeeName || "").trim();
  const eventTitle = String(data.eventTitle || "").trim();
  const certificateNumber = String(
    data.certificateNumber || ""
  ).trim();
  const eventDate = String(data.eventDate || "").trim();
  const venue = String(data.venue || "Not specified").trim();
  const pdfBase64 = String(data.pdfBase64 || "");

  if (
    !isValidEmail(recipient) ||
    !attendeeName ||
    !eventTitle ||
    !certificateNumber ||
    !pdfBase64
  ) {
    return jsonResponse({
      success: false,
      error: "Invalid certificate email request."
    });
  }

  if (pdfBase64.length > 4000000) {
    return jsonResponse({
      success: false,
      error: "Certificate PDF is too large."
    });
  }

  try {
    const safeCertificateNumber = certificateNumber.replace(
      /[^A-Za-z0-9_-]/g,
      ""
    );

    const pdfBytes = Utilities.base64Decode(pdfBase64);

    if (pdfBytes.length === 0) {
      return jsonResponse({
        success: false,
        error: "Certificate PDF is empty."
      });
    }

    const attachment = Utilities.newBlob(
      pdfBytes,
      "application/pdf",
      "Credence-Certificate-" + safeCertificateNumber + ".pdf"
    );

    const safeName = escapeHtml(attendeeName);
    const safeEvent = escapeHtml(eventTitle);
    const safeNumber = escapeHtml(certificateNumber);
    const safeDate = escapeHtml(eventDate);
    const safeVenue = escapeHtml(venue);
    const feedbackUrl = String(data.feedbackUrl || "").trim();
    const safeFeedbackUrl = /^https?:\/\//i.test(feedbackUrl)
      ? escapeHtml(feedbackUrl)
      : "";
    const feedbackHtml = safeFeedbackUrl
      ? `
          <p style="margin-top:22px;">
            <strong>Share your event feedback</strong>
          </p>
          <p>
            We would appreciate your feedback about the event.
            Use the button below and enter the ticket code from your original
            Credence ticket email.
          </p>
          <div style="text-align:center;margin:24px 0;">
            <a href="${safeFeedbackUrl}"
               style="display:inline-block;background:#2563eb;color:#ffffff;
                      padding:14px 24px;text-decoration:none;border-radius:8px;
                      font-weight:bold;">
              Share feedback
            </a>
          </div>
        `
      : "";

    const subject = "Your Credence Event Certificate";

    const htmlBody = `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#172033;line-height:1.6;">
        <div style="background:#2563eb;color:white;padding:24px;text-align:center;border-radius:10px 10px 0 0;">
          <h1 style="margin:0;">Your certificate is ready!</h1>
        </div>

        <div style="padding:24px;border:1px solid #e5e7eb;border-radius:0 0 10px 10px;">
          <p>Hello ${safeName},</p>

          <p>
            Thank you for participating in
            <strong>${safeEvent}</strong>.
          </p>

          <p>Your PDF certificate is attached to this email.</p>

          <div style="background:#eff6ff;padding:16px;border-radius:8px;margin:20px 0;">
            <p><strong>Certificate ID:</strong> ${safeNumber}</p>
            <p><strong>Event date:</strong> ${safeDate}</p>
            <p><strong>Venue:</strong> ${safeVenue}</p>
          </div>

          ${feedbackHtml}

          <p>Thank you for being part of the event!</p>
          <p>— Team Credence</p>
        </div>
      </div>
    `;

    MailApp.sendEmail({
      to: recipient,
      subject: subject,
      body:
        "Hello " + attendeeName +
        ", your certificate for " + eventTitle +
        " is attached to this email. Certificate ID: " +
        certificateNumber +
        (safeFeedbackUrl
          ? "\n\nShare your event feedback: " + feedbackUrl +
            "\nEnter the ticket code from your original Credence ticket email."
          : ""),
      htmlBody: htmlBody,
      attachments: [attachment],
      name: "Credence Student Project"
    });

    return jsonResponse({
      success: true,
      message: "Certificate email sent successfully."
    });

  } catch (error) {
    console.error("Certificate email request failed.");

    return jsonResponse({
      success: false,
      error: "Unable to send certificate email."
    });
  }
}


// STAFF INVITATION EMAIL
function sendStaffInvitationEmail(data) {
  const recipient = String(data.to || "").trim();
  const eventTitle = String(data.eventTitle || "").trim();
  const eventDate = String(data.eventDate || "").trim();
  const organizerName = String(data.organizerName || "Event organizer").trim();
  const invitationLink = String(data.staffInvitationLink || "").trim();
  const expiresAt = String(data.invitationExpiresAt || "").trim();

  if (
    !isValidEmail(recipient) ||
    !eventTitle ||
    !invitationLink ||
    !/^https?:\/\//i.test(invitationLink)
  ) {
    return jsonResponse({
      success: false,
      error: "Invalid staff invitation request."
    });
  }

  const safeTitle = escapeHtml(eventTitle);
  const safeDate = escapeHtml(eventDate);
  const safeOrganizer = escapeHtml(organizerName);
  const safeLink = escapeHtml(invitationLink);
  const safeExpiry = escapeHtml(
    expiresAt ? new Date(expiresAt).toLocaleString("en-IN") : "Within 24 hours"
  );

  const subject = "You're invited to join the event staff - " + eventTitle;

  const htmlBody = `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#172033;">
      <h1 style="color:#6d28d9;">You're invited to join the event staff!</h1>

      <p>Hello,</p>

      <p>
        <strong>${safeOrganizer}</strong> has invited you to work as
        an event staff member for <strong>${safeTitle}</strong>.
      </p>

      <h2>Event details</h2>
      <p><strong>Event:</strong> ${safeTitle}</p>
      <p><strong>Date:</strong> ${safeDate}</p>

      <p>
        To accept this invitation, create your Credence staff account
        using the button below.
      </p>

      <div style="text-align:center;margin:28px 0;">
        <a href="${safeLink}"
           style="display:inline-block;background:#6d28d9;color:#ffffff;
                  padding:14px 24px;text-decoration:none;border-radius:8px;
                  font-weight:bold;">
          Create staff account
        </a>
      </div>

      <p>
        This invitation expires at <strong>${safeExpiry}</strong>
        and can only be used once.
      </p>

      <p>
        If you were not expecting this invitation, you can ignore this email.
      </p>

      <p>— Team Credence</p>
    </div>
  `;

  MailApp.sendEmail({
    to: recipient,
    subject: subject,
    body:
      "You have been invited to join the staff for " + eventTitle +
      ". Create your account using this link: " + invitationLink,
    htmlBody: htmlBody,
    name: "Credence Student Project"
  });

  return jsonResponse({
    success: true,
    message: "Staff invitation email sent."
  });
}


// STAFF ASSIGNMENT EMAIL
function sendStaffAssignmentEmail(data) {
  const recipient = String(data.to || "").trim();
  const eventTitle = String(data.eventTitle || "").trim();
  const eventDate = String(data.eventDate || "").trim();
  const organizerName = String(data.organizerName || "Event organizer").trim();

  if (
    !isValidEmail(recipient) ||
    !eventTitle
  ) {
    return jsonResponse({
      success: false,
      error: "Invalid staff assignment email request."
    });
  }

  const safeTitle = escapeHtml(eventTitle);
  const safeDate = escapeHtml(eventDate);
  const safeOrganizer = escapeHtml(organizerName);

  const subject = "New event staff assignment: " + eventTitle;

  const htmlBody = `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#172033;">
      <h1 style="color:#6d28d9;">New event assignment</h1>

      <p>Hello,</p>

      <p>
        <strong>${safeOrganizer}</strong> has assigned your existing
        Credence staff account to another event.
      </p>

      <h2>Event details</h2>
      <p><strong>Event:</strong> ${safeTitle}</p>
      <p><strong>Date:</strong> ${safeDate}</p>

      <p>
        Sign in to your existing Credence staff account to see this event
        and access its check-in page.
      </p>

      <p>— Team Credence</p>
    </div>
  `;

  MailApp.sendEmail({
    to: recipient,
    subject: subject,
    body:
      "Your existing Credence staff account has been assigned to " +
      eventTitle + ". Sign in to access the event.",
    htmlBody: htmlBody,
    name: "Credence Student Project"
  });

  return jsonResponse({
    success: true,
    message: "Staff assignment email sent."
  });
}


// UTILITIES
function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, function(character) {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    };

    return entities[character];
  });
}

function jsonResponse(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
