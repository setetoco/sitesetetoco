'use client'

import React from 'react'

type Props = { name: string; children: React.ReactNode }

/** Isola o erro de um bloco: ele some da página e os demais continuam. */
export class BlockBoundary extends React.Component<Props, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    console.error(`Bloco "${this.props.name}" falhou ao renderizar`, error)
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}
