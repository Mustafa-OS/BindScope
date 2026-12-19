import type { CSSProperties } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { Asset } from './Asset'
import { stages } from '../model'
import type { Project } from '../model'
import './ProjectIcon.css'

const perimeter = 'M 50 2.5 H 76.5 A 21 21 0 0 1 97.5 23.5 V 76.5 A 21 21 0 0 1 76.5 97.5 H 23.5 A 21 21 0 0 1 2.5 76.5 V 23.5 A 21 21 0 0 1 23.5 2.5 H 50'

/** A project’s current workflow stage, drawn clockwise around its animated icon. */
export function ProjectIcon({ project, size = 88 }: { project: Project; size?: number }) {
  const reducedMotion = useReducedMotion()
  const [stageName, stageNumber] = stages[project.view]
  const progress = Math.min(1, Math.max(0, stageNumber / 7))
  const stageLabel = `${stageName}, stage ${stageNumber} of 7`

  return <span className="project-icon" style={{ '--project-icon-size': `${size}px` } as CSSProperties} title={stageLabel}>
    <Asset kind={project.asset} size={size - 6} className="project-icon-art" />
    <svg className="project-icon-perimeter" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <path className="project-icon-track" d={perimeter} fill="none" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
      <motion.path
        className="project-icon-fill"
        d={perimeter}
        fill="none"
        stroke="#000"
        strokeWidth={180 / size}
        strokeLinecap="round"
        pathLength="100"
        strokeDasharray="100"
        initial={reducedMotion ? false : { strokeDashoffset: 100 }}
        animate={{ strokeDashoffset: 100 - progress * 100 }}
        transition={{ duration: reducedMotion ? 0 : .8, ease: [.22, 1, .36, 1] }}
        opacity={progress === 0 ? 0 : 1}
      />
    </svg>
    <span className="project-icon-stage">{stageLabel}</span>
  </span>
}
