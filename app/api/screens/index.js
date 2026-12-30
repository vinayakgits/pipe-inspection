// THE SCREENS THIS APP SHIPS WITH — designed with @xeplr/ui-factory.
//
// Each entity is two screens: a list, and the add / edit form the list opens
// in a popup. Their records live in a REAL table named for the entity
// ("tasks"), one column per field.
//
// On startup (bin/www) every screen here that has never been published is
// published — which creates its table. After that the DATABASE holds the
// design: change it in the app's Configure UI → Forms, where Publish changes the
// table to match. Editing a .screen.json later changes nothing for an
// already-published screen.
//
// ADD ONE: follow "Create a new UI" in the project's CLAUDE.md — or ask Claude
// to, with the prompt there. Every form's folder holds the same files:
//
//   screens/<form>/<form>.entity.json       its name and fields
//   screens/<form>/<form>-list.screen.json  the list
//   screens/<form>/<form>-edit.screen.json  the add / edit form
//   screens/<form>/<form>.model.js          server model — getters / setters
//
// Code around a form's records — checks on save, an email after — is not in
// these folders: it is a FUNCTION in functions/, named in the screen's
// `events` (task-edit.screen.json names tidyTaskTitle).

module.exports = {
  // Publish order is worked out for you: a table before the dropdowns that
  // point at it, lists last.
  documents: [
    // HOME: the way to every place, as tiles (ui/src/pages/Home.jsx hands in the menu).
    require('./home/home-board.screen.json'),
    // A pipe inspection: its form, its result, the list of them; one mark, and its Correct / Wrong popup.
    require('./pipe_case/pipe-case-edit.screen.json'),
    require('./pipe_mark/pipe-mark-edit.screen.json'),
    require('./pipe_mark/pipe-mark-check.screen.json'),
    require('./pipe_case/pipe-case-view.screen.json'),
    // What the phone app reads for its own result page (mobile/src/app/case/[id].jsx).
    require('./pipe_case/pipe-case-phone.screen.json'),
    require('./pipe_case/pipe-case-list.screen.json'),
    // The emails this app sends (no table: rows from emailTemplateRows); a row
    // opens the email designer (ui/src/pages/EmailTemplate.jsx).
    require('./email_template/email-template-list.screen.json')
  ],

  // How each table's values are shaped (none needs more than the default).
  models: []
};
