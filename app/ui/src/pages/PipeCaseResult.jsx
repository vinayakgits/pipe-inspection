// THE RESULT — marked photo, pipes to answer, close the case (screen "pipe_case_view").
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { FactoryScreen } from '@xeplr/ui-factory'
import { factory } from '../api/factory.js'

export default function PipeCaseResult() {
  const { id } = useParams()
  const [screen, setScreen] = useState(null)
  const [record, setRecord] = useState(null)
  const [error, setError] = useState(null)
  const load = () => factory.fetchRecord({ screen: 'pipe_case_view', id }).then(setRecord, (e) => setError(e.message))

  useEffect(() => { factory.loadScreen('pipe_case_view').then(setScreen, (e) => setError(e.message)) }, [])
  useEffect(() => { load() }, [id])

  return (
    <div className="app-page app-case-result">
      {error && <div className="app-error">Could not open this inspection — {error}</div>}
      {/* An answer changes the counts and the photo: read the case again after every press. */}
      {screen && record && <FactoryScreen document={screen} record={record} {...factory.screenProps} onButtonDone={load} reloadKey={record.recordModifiedDate} />}
    </div>
  )
}
