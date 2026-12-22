const MASTER_FOLDER_ID = 'YOUR_FOLDER_ID_HERE'; 
const TEMPLATE_DOC_ID = 'YOUR_TEMPLATE_ID_HERE';
const RESPONSES_TAB_NAME = 'Form Responses 10'; // Change if your response tab has a different name
const EMAILS_TAB_NAME = 'emails';

// Map internal tags to friendly display names for the missing-report callout
const SUBCOMMITTEE_LABELS = {
  "safety_minutes": "Safety Minute",
  "previous meetings minutes": "Secretary (Meeting Minutes)",
  "Scoutmaster_mcconnell_Report": "Scoutmaster (Boy Troop)",
  "Membership_Report": "Membership",
  "Recruiting_Report": "Recruiting",
  "Training_Report": "Training",
  "Treasurer_Report": "Treasurer",
  "Fall_wreaths_Report": "Fall Wreaths",
  "Popcorn_Report": "Fall Popcorn",
  "EggMyYard_Report": "Egg My Yard",
  "Advancement_Report": "Advancement",
  "Eagle_Report": "Eagle Coordinator",
  "Awards_Report": "Awards",
  "Outdoor_Report": "Outdoor Program",
  "Fun_Report": "Fun Committee",
  "Announcement_Report": "Announcements / Other Business",
  "cor_report": "Chartered Org Rep (COR)"
};

// ==========================================
// CUSTOM MENU IN GOOGLE SHEETS
// ==========================================
function onOpen() {
  const ui = SpreadsheetApp.getUi();
  ui.createMenu('Troop 510 Menu')
      .addItem('Generate Latest Agenda (Current Month)', 'manualGenerateCurrent')
      .addItem('Activate Live Form Sync', 'setupFormTrigger')
      .addItem('Force Form Display Update', 'updateFormWithLatest')
      .addToUi();
}

function manualGenerateCurrent() {
  const today = new Date();
  const twoMonthsFromNow = new Date(today.getTime() + (60 * 24 * 60 * 60 * 1000));
  const calendars = CalendarApp.getAllCalendars();
  
  let currentMeetingEvent = null;

  for (let i = 0; i < calendars.length; i++) {
    const events = calendars[i].getEvents(today, twoMonthsFromNow, {search: 'Committee Meeting'});
    if (events.length > 0) {
      currentMeetingEvent = events[0];
      break;
    }
  }
  
  if (currentMeetingEvent) {
    const currentMeetingDate = currentMeetingEvent.getStartTime();
    const meetingLocation = currentMeetingEvent.getLocation() || "American Legion";
    const currentAgenda = generateAgenda(currentMeetingDate, true);
    
    sendHtmlEmail(
      currentAgenda.docUrl,
      "#",
      currentMeetingDate,
      null,
      currentAgenda.folderUrl,
      meetingLocation,
      currentAgenda.missingReports,
      currentAgenda.minutesUrl
    );
    updateFormWithLatest();
    SpreadsheetApp.getUi().alert("Agenda Updated! Check your email for the new link.");
  } else {
    SpreadsheetApp.getUi().alert("Error: Could not find an upcoming Committee Meeting on the calendar.");
  }
}

// ==========================================
// ONE-TIME HELPER: ADD cor_report TO EXISTING FORM
// ==========================================
function addCorReportToExistingForm() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const formUrl = ss.getFormUrl();
  if (!formUrl) {
    Logger.log("No form is attached to this sheet.");
    return;
  }

  const form = FormApp.openByUrl(formUrl);
  const listItem = form.getItems(FormApp.ItemType.LIST)[0].asListItem();
  const choices = listItem.getChoices();

  // Prevent duplicate entry if run more than once
  const alreadyExists = choices.some(c => c.getValue() === 'Chartered Org Rep (COR)');
  if (alreadyExists) {
    Logger.log("cor_report already exists on the form.");
    return;
  }

  const pageBreak = form.addPageBreakItem()
    .setTitle('Chartered Org Rep (COR)')
    .setGoToPage(FormApp.PageNavigationType.SUBMIT);
  const question = form.addParagraphTextItem()
    .setTitle('cor_report')
    .setRequired(true);
  question.setHelpText("Please provide your update in this box.");

  choices.push(listItem.createChoice('Chartered Org Rep (COR)', pageBreak));
  listItem.setChoices(choices);
  Logger.log("Added cor_report to the existing form successfully!");
}

// ==========================================
// REAL-TIME FORM DASHBOARD SYNC
// ==========================================
function setupFormTrigger() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const triggers = ScriptApp.getProjectTriggers();
  
  let hasTrigger = triggers.some(t => t.getHandlerFunction() === 'updateFormWithLatest');
  if (!hasTrigger) {
    ScriptApp.newTrigger('updateFormWithLatest')
      .forSpreadsheet(ss)
      .onFormSubmit()
      .create();
    SpreadsheetApp.getUi().alert("Live Sync Activated! The form will now automatically update itself every time someone hits submit.");
  } else {
    SpreadsheetApp.getUi().alert("Live Sync is already active on this form.");
  }
  
  updateFormWithLatest();
}

function updateFormWithLatest() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const formUrl = ss.getFormUrl();
  if (!formUrl) return;
  
  const form = FormApp.openByUrl(formUrl);
  const today = new Date();
  const twoMonthsFromNow = new Date(today.getTime() + (60 * 24 * 60 * 60 * 1000));
  const calendars = CalendarApp.getAllCalendars();
  
  let currentMeetingDate = null; 
  for (let i = 0; i < calendars.length; i++) {
    const events = calendars[i].getEvents(today, twoMonthsFromNow, {search: 'Committee Meeting'});
    if (events.length > 0) {
      currentMeetingDate = events[0].getStartTime();
      break;
    }
  }
  
  let latestResponses = {};
  let isPending = false;

  if (currentMeetingDate) {
    const daysUntilMeeting = (currentMeetingDate.getTime() - today.getTime()) / (1000 * 3600 * 24);
    isPending = daysUntilMeeting > 20;

    if (!isPending) {
      const sheet = ss.getSheetByName(RESPONSES_TAB_NAME) || ss.getSheets()[0];
      const data = sheet.getDataRange().getValues();
      const headers = data[0]; 
      const tenDaysBeforeMeeting = new Date(currentMeetingDate.getTime() - (10 * 24 * 60 * 60 * 1000));

      for (let i = 1; i < data.length; i++) {
        const timestamp = new Date(data[i][0]); 
        if (timestamp >= tenDaysBeforeMeeting) {
          for (let j = 1; j < headers.length; j++) { 
            if (data[i][j] !== "") {
              latestResponses[headers[j]] = data[i][j];
            }
          }
        }
      }
    }
  }

  const items = form.getItems(FormApp.ItemType.PARAGRAPH_TEXT);
  items.forEach(item => {
    let pItem = item.asParagraphTextItem();
    let tag = pItem.getTitle();
    
    let basePrompt = (tag === "previous meetings minutes") 
      ? "Please paste ONLY the Google Doc link to last month's approved meeting minutes so it can generate a QR code." 
      : "Please provide your update in this box. To keep things simple, consider addressing:\n• What did you accomplish?\n• What are you working on?\n• Do you need help with any problems?\n• Any future plans or announcements?";
    
    let currentText = isPending ? "Pending next month's submissions." : (latestResponses[tag] || "No update currently on file.");
    
    pItem.setHelpText(`${basePrompt}\n\n👇 CURRENTLY FILED REPORT (Review Only) 👇\n--------------------------------------------------\n${currentText}\n--------------------------------------------------\n(Submit a new response below to overwrite this.)`);
  });
}

// ==========================================
// 1. RUN THIS ONCE TO BUILD THE FORM
// ==========================================
function buildTroopForm() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  
  if (ss.getFormUrl()) {
    Logger.log("A form is already attached to this sheet. If you want to rebuild it, you must unlink the current form from the sheet first.");
    return;
  }

  const form = FormApp.create('Troop 510 Monthly Subcommittee Reports');
  form.setDescription('Welcome to the new streamlined reporting process! \n\nPlease select your subcommittee and submit your monthly report for the upcoming committee meeting at the American Legion. Your answers will be automatically added to the meeting agenda.');
  form.setDestination(FormApp.DestinationType.SPREADSHEET, ss.getId());
  
  form.setAllowResponseEdits(true); 

  const subcommittees = [
    { name: "Safety Minute", tag: "safety_minutes" },
    { name: "Secretary (Meeting Minutes Link)", tag: "previous meetings minutes" },
    { name: "Scoutmaster (Boy Troop)", tag: "Scoutmaster_mcconnell_Report" },
    { name: "Membership", tag: "Membership_Report" },
    { name: "Recruiting", tag: "Recruiting_Report" },
    { name: "Training", tag: "Training_Report" },
    { name: "Treasurer", tag: "Treasurer_Report" },
    { name: "Fall Wreaths", tag: "Fall_wreaths_Report" },
    { name: "Fall Popcorn", tag: "Popcorn_Report" },
    { name: "Egg My Yard", tag: "EggMyYard_Report" },
    { name: "Advancement", tag: "Advancement_Report" },
    { name: "Eagle Coordinator", tag: "Eagle_Report" },
    { name: "Awards", tag: "Awards_Report" },
    { name: "Outdoor Program", tag: "Outdoor_Report" },
    { name: "Fun Committee", tag: "Fun_Report" },
    { name: "Announcements / Other Business", tag: "Announcement_Report" },
    { name: "Chartered Org Rep (COR)", tag: "cor_report" }
  ];

  const mcItem = form.addListItem().setTitle('Select your Subcommittee / Role').setRequired(true);
  const choices = [];
  const standardPrompt = "Please provide your update in this box.";

  subcommittees.forEach(sub => {
    const pageBreak = form.addPageBreakItem().setTitle(sub.name).setGoToPage(FormApp.PageNavigationType.SUBMIT);
    const question = form.addParagraphTextItem().setTitle(sub.tag).setRequired(true);
    question.setHelpText(standardPrompt);
    choices.push(mcItem.createChoice(sub.name, pageBreak));
  });

  mcItem.setChoices(choices);
  Logger.log('Form built successfully!');
}

// ==========================================
// 2. THE AUTOMATED DAILY CALENDAR TRIGGER
// ==========================================
function runDailyCalendarCheck() {
  ensureTwoMonthsFoldersExist();
  
  const today = new Date();
  const tenDaysFromNow = new Date(today.getTime() + (10 * 24 * 60 * 60 * 1000));
  
  const calendars = CalendarApp.getAllCalendars();
  let foundMeeting = false;

  for (let i = 0; i < calendars.length; i++) {
    const events = calendars[i].getEventsForDay(tenDaysFromNow, {search: 'Committee Meeting'});
    if (events.length > 0) {
      const currentMeetingEvent = events[0];
      const currentMeetingDate = currentMeetingEvent.getStartTime();
      const meetingLocation = currentMeetingEvent.getLocation() || "American Legion";
      const currentAgenda = generateAgenda(currentMeetingDate, true);
      
      const nextMeetingDate = getNextMeetingDateObj(currentMeetingDate);
      let nextAgendaUrl = "#";
      if (nextMeetingDate) {
        const nextAgenda = generateAgenda(nextMeetingDate, false);
        nextAgendaUrl = nextAgenda.docUrl;
      }

      sendHtmlEmail(
        currentAgenda.docUrl,
        nextAgendaUrl,
        currentMeetingDate,
        nextMeetingDate,
        currentAgenda.folderUrl,
        meetingLocation,
        currentAgenda.missingReports,
        currentAgenda.minutesUrl
      );
      updateFormWithLatest();
      foundMeeting = true;
      break; 
    }
  }
  
  if (!foundMeeting) {
    Logger.log("No Committee Meeting found 10 days from now across any calendar.");
  }
}

// ==========================================
// 3. RUN THIS TO TEST EVERYTHING RIGHT NOW
// ==========================================
function testRunNow() {
  ensureTwoMonthsFoldersExist();
  const today = new Date();
  
  const twoMonthsFromNow = new Date(today.getTime() + (60 * 24 * 60 * 60 * 1000));
  const calendars = CalendarApp.getAllCalendars();
  
  let currentMeetingDate = today;
  let meetingLocation = "American Legion";

  for (let i = 0; i < calendars.length; i++) {
    const events = calendars[i].getEvents(today, twoMonthsFromNow, {search: 'Committee Meeting'});
    if (events.length > 0) {
      currentMeetingDate = events[0].getStartTime();
      meetingLocation = events[0].getLocation() || "American Legion";
      break;
    }
  }
  
  const currentAgenda = generateAgenda(currentMeetingDate, true);
  
  const nextMeetingDate = getNextMeetingDateObj(currentMeetingDate);
  let nextAgendaUrl = "#";
  if (nextMeetingDate) {
    const nextAgenda = generateAgenda(nextMeetingDate, false);
    nextAgendaUrl = nextAgenda.docUrl;
  }

  sendHtmlEmail(
    currentAgenda.docUrl,
    nextAgendaUrl,
    currentMeetingDate,
    nextMeetingDate,
    currentAgenda.folderUrl,
    meetingLocation,
    currentAgenda.missingReports,
    currentAgenda.minutesUrl
  );
  updateFormWithLatest(); 
}

// ==========================================
// BACKGROUND PROCESSES (DO NOT RUN DIRECTLY)
// ==========================================
function ensureTwoMonthsFoldersExist() {
  const masterFolder = DriveApp.getFolderById(MASTER_FOLDER_ID);
  const today = new Date();
  
  createFolderIfNotExists(masterFolder, today);
  
  const nextMonth = new Date(today);
  nextMonth.setMonth(nextMonth.getMonth() + 1);
  createFolderIfNotExists(masterFolder, nextMonth);
}

function createFolderIfNotExists(parentFolder, dateObj) {
  const year = dateObj.getFullYear();
  const monthStr = String(dateObj.getMonth() + 1).padStart(2, '0'); 
  const folderName = `${year}-${monthStr}_committee_meeting`; 
  
  const folders = parentFolder.getFoldersByName(folderName);
  if (!folders.hasNext()) {
    parentFolder.createFolder(folderName);
  }
}

function formatMeetingDate(dateObj) {
  if (!dateObj) return "[Date Not Found]";
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec"];
  return `${monthNames[dateObj.getMonth()]} ${dateObj.getDate()}, ${dateObj.getFullYear()}`;
}

function getNextMeetingDateObj(currentMeetingDate) {
  const searchStart = new Date(currentMeetingDate.getTime() + (24 * 60 * 60 * 1000));
  const searchEnd = new Date(searchStart.getTime() + (60 * 24 * 60 * 60 * 1000));
  const calendars = CalendarApp.getAllCalendars();
  
  for (let i = 0; i < calendars.length; i++) {
    const events = calendars[i].getEvents(searchStart, searchEnd, {search: 'Committee Meeting'});
    if (events.length > 0) {
      return events[0].getStartTime();
    }
  }
  return null;
}

function getNextMeetingDateFormatted(currentMeetingDate) {
  const nextDate = getNextMeetingDateObj(currentMeetingDate);
  if (nextDate) return formatMeetingDate(nextDate);
  return "[No meeting found in next 60 days]";
}

function generateAgenda(meetingDate, isCurrentMonth = true) {
  const year = meetingDate.getFullYear();
  const monthStr = String(meetingDate.getMonth() + 1).padStart(2, '0');
  const folderName = `${year}-${monthStr}_committee_meeting`; 
  const docName = `${year}.${Utilities.formatDate(meetingDate, "CST", "MM.dd")} - Meeting Agenda`;

  const masterFolder = DriveApp.getFolderById(MASTER_FOLDER_ID);
  const folderIterator = masterFolder.getFoldersByName(folderName);
  let targetFolder = folderIterator.hasNext() ? folderIterator.next() : masterFolder.createFolder(folderName);

  // UPDATE FORM INSTRUCTIONS DYNAMICALLY
  if (isCurrentMonth) {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const formUrl = ss.getFormUrl();
    if (formUrl) {
      const form = FormApp.openByUrl(formUrl);
      form.setDescription(`Welcome to the new streamlined reporting process!\n\n📂 COMPLEX REPORTS & DOCUMENTS:\nIf your report requires specific formatting or is very long, please create a Google Doc in this month's shared folder: \n${targetFolder.getUrl()}\n\nOnce created, simply paste ONLY the link to your document into your section below. The system will automatically convert your link into a QR code for the printed agenda!\n\nOtherwise, just type your plain text update below.`);
    }
  }

  const existingDocs = targetFolder.getFilesByName(docName);
  while (existingDocs.hasNext()) {
    existingDocs.next().setTrashed(true);
  }

  const templateDoc = DriveApp.getFileById(TEMPLATE_DOC_ID);
  const newDoc = templateDoc.makeCopy(docName, targetFolder);
  const doc = DocumentApp.openById(newDoc.getId());
  const body = doc.getBody();
  const header = doc.getHeader();

  const formattedCurrentDate = formatMeetingDate(meetingDate);
  if (header) {
    header.replaceText("<<CURRENT_MEETING_DATE>>", formattedCurrentDate);
  }
  body.replaceText("<<CURRENT_MEETING_DATE>>", formattedCurrentDate);
  
  const nextMeetingFormatted = getNextMeetingDateFormatted(meetingDate);
  body.replaceText("<<NEXT_MEETING_DATE>>", nextMeetingFormatted);

  const today = new Date();
  const daysUntilMeeting = (meetingDate.getTime() - today.getTime()) / (1000 * 3600 * 24);
  const isPending = daysUntilMeeting > 20;
  
  const tags = [
    "safety_minutes", "previous meetings minutes", "Scoutmaster_mcconnell_Report",
    "Membership_Report", "Recruiting_Report", "Training_Report", "Treasurer_Report", 
    "Fall_wreaths_Report", "Popcorn_Report", "EggMyYard_Report", "Advancement_Report", 
    "Eagle_Report", "Awards_Report", "Outdoor_Report", "Fun_Report", "Announcement_Report",
    "cor_report"
  ];

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(RESPONSES_TAB_NAME) || ss.getSheets()[0];
  const data = sheet.getDataRange().getValues();
  const headers = data[0]; 
  
  let latestResponses = {};
  const tenDaysBeforeMeeting = new Date(meetingDate.getTime() - (10 * 24 * 60 * 60 * 1000));

  if (!isPending) {
    for (let i = 1; i < data.length; i++) {
      const timestamp = new Date(data[i][0]); 
      if (timestamp >= tenDaysBeforeMeeting) {
        for (let j = 1; j < headers.length; j++) { 
          if (data[i][j] !== "") {
            latestResponses[headers[j]] = data[i][j];
          }
        }
      }
    }
  }

  let missingReports = [];
  let minutesUrl = "";

  tags.forEach(tag => {
    if (isPending) {
      body.replaceText(`<<${tag}>>`, "[Pending next month's submissions]");
      return; 
    }

    let rawResponse = latestResponses[tag];
    if (!rawResponse || String(rawResponse).trim() === "") {
      missingReports.push(SUBCOMMITTEE_LABELS[tag] || tag);
    }

    let reportText = String(rawResponse || "No update").trim();
    const isUrl = /^https?:\/\/[^\s]+$/.test(reportText);

    // Capture previous month's minutes URL for the email
    if (tag === "previous meetings minutes" && isUrl) {
      minutesUrl = reportText;
    }

    if (isUrl) {
      let found = body.findText(`<<${tag}>>`);
      while (found) {
        let textElem = found.getElement().asText();
        let start = found.getStartOffset();
        let end = found.getEndOffsetInclusive();
        
        textElem.deleteText(start, end);
        let p = textElem.getParent().asParagraph();
        
        let qrUrl = "https://quickchart.io/qr?size=75&text=" + encodeURIComponent(reportText);
        try {
          let blob = UrlFetchApp.fetch(qrUrl).getBlob();
          let inlineImage = p.appendInlineImage(blob);
          inlineImage.setWidth(75);
          inlineImage.setHeight(75);
          
          let linkText = p.appendText("  🔗 Link to Document");
          linkText.setLinkUrl(reportText);
        } catch(e) {
           p.appendText(reportText);
        }
        
        found = body.findText(`<<${tag}>>`, found);
      }
    } else {
      body.replaceText(`<<${tag}>>`, reportText);
    }
  });
  
  doc.saveAndClose();
  return {
    docUrl: newDoc.getUrl(),
    folderUrl: targetFolder.getUrl(),
    missingReports: missingReports,
    minutesUrl: minutesUrl
  };
}

function sendHtmlEmail(currentAgendaUrl, nextAgendaUrl, currentMeetingDate, nextMeetingDate, currentFolderUrl, meetingLocation, missingReports, minutesUrl) {
  const activeUserEmail = Session.getActiveUser().getEmail();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  
  // Gather emails from the "emails" tab (Column A)
  const emailsSheet = ss.getSheetByName(EMAILS_TAB_NAME);
  let recipientList = [activeUserEmail];

  if (emailsSheet) {
    const emailData = emailsSheet.getDataRange().getValues();
    for (let i = 0; i < emailData.length; i++) {
      const val = String(emailData[i][0]).trim();
      if (val.includes('@')) {
        recipientList.push(val);
      }
    }
  }
  const uniqueRecipients = [...new Set(recipientList)].join(',');
  
  const formUrl = ss.getFormUrl() || "Form not created yet. Run buildTroopForm() first.";
  const sheetUrl = ss.getUrl();
  
  const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const currentMonthName = monthNames[currentMeetingDate.getMonth()];
  const nextMonthName = nextMeetingDate ? monthNames[nextMeetingDate.getMonth()] : "Next Month";

  // Format exact meeting date & start time from the calendar event
  const meetingDateTimeStr = Utilities.formatDate(currentMeetingDate, Session.getScriptTimeZone(), "EEEE, MMMM d, yyyy 'at' h:mm a");
  const locationDisplay = meetingLocation || "American Legion";

  let nextAgendaHtml = nextAgendaUrl !== "#" 
    ? `<a href="${nextAgendaUrl}" style="color: #1a73e8;">Drafted Agenda (${nextMonthName})</a> <br><span style="font-size: 12px; color: #666;">(Pre-generated with clean placeholders)</span>`
    : `<span style="color: red;">No calendar event found for next month.</span>`;

  let minutesHtml = minutesUrl
    ? `<li style="margin-bottom: 15px;">
         <strong>Previous Month's Minutes:</strong> <a href="${minutesUrl}" style="color: #1a73e8;">Review Last Month's Minutes</a>
         <br><span style="font-size: 12px; color: #666;">(Please review ahead of the meeting)</span>
       </li>`
    : "";

  let missingReportsHtml = (missingReports && missingReports.length > 0)
    ? `<div style="background-color: #fff8e1; border-left: 4px solid #f59e0b; padding: 10px 14px; margin: 20px 0; font-size: 13px;">
         <strong>No submissions yet for:</strong> ${missingReports.join(", ")}
         <br><span style="color: #666;">Please submit your update using the form above whenever you're ready.</span>
       </div>`
    : `<div style="background-color: #e8f5e9; border-left: 4px solid #2e7d32; padding: 10px 14px; margin: 20px 0; font-size: 13px;">
         <strong>All subcommittee reports have been submitted!</strong>
       </div>`;

  let htmlBody = `
    <div style="font-family: Arial, sans-serif; color: #333; line-height: 1.5;">
      <h2 style="color: #003F87; margin-bottom: 6px;">Troop 510 Committee Meeting & Agenda</h2>
      <p style="margin-top: 0; font-size: 14px;">
        <strong>When:</strong> ${meetingDateTimeStr}<br>
        <strong>Where:</strong> ${locationDisplay}
      </p>
      
      <h3 style="border-bottom: 1px solid #ccc; padding-bottom: 5px;">Your Action Links</h3>
      <ul>
        <li style="margin-bottom: 15px;">
          <strong>Send to Committee:</strong> <a href="${formUrl}" style="color: #1a73e8; font-weight: bold;">Master Subcommittee Report Form</a>
          <br><span style="font-size: 12px; color: #666;">(This form description has been dynamically updated with the link to the ${currentMonthName} Google Drive folder.)</span>
        </li>
        <li style="margin-bottom: 15px;">
          <strong>Current Month Agenda:</strong> <a href="${currentAgendaUrl}" style="color: #1a73e8;">Drafted Agenda (${currentMonthName})</a>
          <br><span style="font-size: 12px; color: #666;">(Recent form responses and QR codes have been injected)</span>
        </li>
        <li style="margin-bottom: 15px;">
          <strong>${currentMonthName} Drive Folder:</strong> <a href="${currentFolderUrl}" style="color: #1a73e8;">Open Meeting Folder</a>
          <br><span style="font-size: 12px; color: #666;">(Upload supporting docs, flyers, or complex reports here)</span>
        </li>
        ${minutesHtml}
        <li style="margin-bottom: 15px;">
          <strong>Next Month Prep:</strong> ${nextAgendaHtml}
        </li>
        <li style="margin-bottom: 10px;">
          <strong>Raw Data:</strong> <a href="${sheetUrl}" style="color: #1a73e8;">Responses Spreadsheet</a>
        </li>
      </ul>

      ${missingReportsHtml}
      
      <hr style="border: 0; height: 1px; background: #eee; margin: 20px 0;" />
      <p style="font-size: 12px; color: #777;"><em>Note: The current and next month's folders are confirmed active in Google Drive. Submitting the form again automatically overwrites your previous entry in the agenda.</em></p>
    </div>
  `;

  MailApp.sendEmail({
    to: uniqueRecipients,
    subject: `[Troop 510] ${currentMonthName} Committee Meeting & Agenda Links`,
    htmlBody: htmlBody
  });
}
