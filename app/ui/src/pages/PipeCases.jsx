// PIPE INSPECTIONS — the list (screen "pipe_case_list"). New opens the form, a row opens the result.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FactoryScreen } from '@xeplr/ui-factory'
import { factory } from '../api/factory.js'

export default function PipeCases() {
  const [screen, setScreen] = useState(null)
  const [error, setError] = useState(null)
  const navigate = useNavigate()

  useEffect(() => { factory.loadScreen('pipe_case_list').then(setScreen, (e) => setError(e.message)) }, [])

  return (
    <div className="app-page">
      {error && <div className="app-error">Could not load the inspections — {error}</div>}
      {screen && <FactoryScreen document={screen} {...factory.screenProps} onOpenRecord={({ id }) => navigate(id ? `/inspections/${id}` : '/inspections/new')} />}
    </div>
  )
}
