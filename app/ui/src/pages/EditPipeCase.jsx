// A NEW INSPECTION — details, Next, photo (screen "pipe_case_edit"). Save waits for the photo to be
// checked, then the result opens.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FactoryScreen, FactoryHooks } from '@xeplr/ui-factory'
import { factory } from '../api/factory.js'

class PipeCaseHooks extends FactoryHooks {
  async save(values, ctx) {
    // The photo is on step 2: say so, instead of a mark on a field nobody can see. (The server refuses it too.)
    if (!values.photo) throw new Error('Take a photo first: press Next')
    const saved = await super.save(values, ctx)
    this.savedId = saved && saved.id
    return saved
  }
}

export default function EditPipeCase() {
  const [screen, setScreen] = useState(null)
  const [error, setError] = useState(null)
  const [hooks] = useState(() => new PipeCaseHooks())
  const navigate = useNavigate()

  useEffect(() => { factory.loadScreen('pipe_case_edit').then(setScreen, (e) => setError(e.message)) }, [])

  return (
    <div className="app-page">
      {error && <div className="app-error">Could not load the form — {error}</div>}
      {screen && (
        <FactoryScreen document={screen} {...factory.screenProps} hooks={hooks}
          onDone={() => navigate(hooks.savedId ? `/inspections/${hooks.savedId}` : '/inspections', { replace: true })} />
      )}
    </div>
  )
}
