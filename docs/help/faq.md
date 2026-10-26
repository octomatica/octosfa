---
title: Frequently asked questions
roles: [platform_admin, project_admin, supervisor, observer]
order: 0
---

## Signing in and passwords

### I can't sign in. What should I check?

Check that you use the email your administrator gave you and that Caps Lock is off. After too
many attempts the sign-in is paused for a while: wait and try again. If it still fails, ask the
Project admin of your project to select **Reset password** on your user card and give you the new
password.

### I forgot my password. Can I reset it myself?

Not yet. Ask the Project admin of your project: **Reset password** on your user card gives you a new
password. Your visits not sent yet stay on the phone and go after you sign in with the new password.

### A field worker lost their phone. What do I do?

Open the user's card in **Users** and select **Revoke** next to the phone in **Devices**. The phone
wipes its data at its next connection; visits not sent from it are lost. The field worker signs in on
a new phone with the same password.

### Why do I see only some projects?

You see the projects where you have a role. Ask the Project admin of a project to add you to it.

### How do I find help for the screen I'm on?

Select **?** at the top of the screen: the article about this screen opens on the side. **Help** in
the top bar opens all articles for your role, with search.

### How do I switch to the dark theme?

Open the menu with your email at the top right and choose **System**, **Light** or **Dark** under
**Theme**. **System** follows the setting of your computer. The choice is kept in this browser.
**What OctoSFA can do** (a page about the features of the system) and **Sign out** are in the same
menu.

### How do I switch the language to Russian?

Open the menu with your email at the top right and choose **System**, **English** or **Русский**
under **Language**. **System** follows the language of your browser: Russian if the browser is set to
Russian, otherwise English. The screen changes at once, and the choice is kept in this browser. The
texts your project wrote itself, like questions of the visit template and names of outlets, stay as
they were written.

## Importing files

### Which files can I import?

CSV in UTF-8 or XLSX, up to 10 MB, with the column names in the first row. Each import screen
(outlets, products, product lists, visit plan, users) has **Download template** with the right
columns.

### I imported the same file twice. Do I get duplicates?

No. Outlets and SKU are matched by `external_code`, users by email: a known one is updated, a new
one is added. Plan rules of one employee and outlet replace that pair's active rules.

### Some rows have errors. Was anything imported?

Yes: the rows without errors are imported. Rows with errors are listed with their row number, column
and problem. Fix them in the file and import it again.

### My file opens with broken letters in Excel.

Save it as CSV UTF-8 ("CSV UTF-8 (Comma delimited)" in Excel) or as XLSX.

## The visit template

### I changed the template but the phones don't show it.

Changes are made in the draft. Select **Publish** on the Visit template screen or in the builder.
The phones get the new version with their next sync; a visit already started keeps its version.

### Publishing fails with errors.

Nothing was published, the current version stays. **Errors** lists each problem with where it is in
the template: fix them and publish again.

### Why can't I change the key or the type of a question?

Reports and conditions use keys, and old answers keep their meaning. After a question is published,
its key and type are fixed: for a new meaning, add a new question.

## Visit plan and visits

### A field worker doesn't see an outlet or a planned visit.

Check that the outlet is active and assigned to the field worker, and that the plan has a rule for
that day. The phone gets the change with its next sync; ask the field worker to sync with a
connection. The plan covers yesterday to 7 days ahead.

### A visit is missing from the Visits list.

A visit appears after the phone sends it, and field workers often work offline. If the server refused
it, it is in **Rejected uploads** with the reason.

### Why does a visit show "Outside" or "too short"?

**Outside** — the visit started farther from the outlet than its radius. **too short** or
**too long** — the duration is outside the limits set in the template. These are flags for
checking, the visit is accepted anyway.

## Tasks

### When does the field worker see a new task?

With the next sync of their phone. The task shows at the top of the visit to its outlet until it is
done, cancelled or past its due date.

### A field worker gets no notifications about new tasks or messages.

Ask them to open **Settings** in the app (the gear on the main screen) and check **Notifications**:
**Tasks** and **Chat messages** switch them on or off for this phone. **Announcements** always come.
If notifications of the app are off in the phone, the section says so and offers **Open settings**.
Without a notification the task still comes with the next sync.

### Can I change a task after it is done?

No. A done or cancelled task cannot be changed. Set a new task if more work is needed.

## Reports and exports

### How fresh are the reports?

A visit appears in the reports within a minute after the server accepts it.

### A report says it is not set up.

The report needs a question of the visit template, for example which Yes/No question means
availability. The Project admin chooses it in the project settings, section **Reports**.

### Where is my Excel file?

Files are prepared in the background. Open **Exports** at the top of the project's pages: your files
of the last 7 days are there. A download link works for 24 hours; select **Download** again for a new
one.

### Can I share a report with the same filters?

Yes. The filters are part of the page address: copy the link. The other person needs access to the
project and sees only what their role allows.

## Photos

### How long are photos kept?

As long as the photo retention term of the project, 12 months by default. Then the photo file is
deleted, while the visit, its answers and the report figures stay. A deleted photo shows "Deleted by
retention policy" with the date.

### Can I keep photos longer?

Yes, if you are the Project admin: change **Photo retention, months** in the project settings. A
longer term applies to all photos not deleted yet. A shorter term asks to confirm and deletes nothing
earlier than 14 days later. Deleted photos cannot be restored.

### Why does a photo show "Waiting for upload"?

Photos upload separately from the answers, often later, when the phone has a good connection. The
photo appears when it arrives.
