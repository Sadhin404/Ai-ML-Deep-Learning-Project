import { motion } from 'framer-motion';
import { BrainCircuit, GraduationCap, IdCard, Layers } from 'lucide-react';
import { PageHeader } from '../components/ui';
import shadhinPhoto from '../assets/shadhin.jpg';

export default function About() {
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="About Us" sub="The developer behind DocuMind AI." />
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }}
        className="card overflow-hidden">
        <div className="h-28 sm:h-32" style={{ background: 'linear-gradient(120deg,#1e3a8a,#6d5cff 60%,#0ea5e9)' }} />
        <div className="px-6 pb-7 sm:px-8">
          <img src={shadhinPhoto} alt="Shadhin Khan"
            className="-mt-16 h-32 w-32 rounded-3xl object-cover object-top shadow-xl sm:-mt-20 sm:h-40 sm:w-40"
            style={{ border: '4px solid var(--surface, #fff)' }} />
          <h2 className="mt-4 text-2xl font-extrabold tracking-tight sm:text-3xl">Shadhin Khan</h2>
          <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--accent)' }}>
            <BrainCircuit size={15} /> Developer of DocuMind AI
          </p>
          <div className="mt-5 grid gap-3 text-sm sm:grid-cols-2">
            <div className="flex items-center gap-2.5"><IdCard size={16} style={{ color: 'var(--accent)' }} />
              <span><strong>Student ID:</strong> 0572310005101003</span></div>
            <div className="flex items-center gap-2.5"><Layers size={16} style={{ color: 'var(--accent)' }} />
              <span><strong>Batch:</strong> 27th (Spring-2023)</span></div>
            <div className="flex items-center gap-2.5 sm:col-span-2"><GraduationCap size={16} style={{ color: 'var(--accent)' }} />
              <span>Department of Computer Science &amp; Engineering, First Capital University of Bangladesh, Chuadanga</span></div>
          </div>
          <p className="muted mt-5 max-w-2xl text-sm leading-relaxed">
            DocuMind AI is an LLM-driven Retrieval-Augmented Generation system built to help students
            learn from their own documents. Upload a PDF and ask questions in Bangla or English —
            answers come with page-level citations, so every claim can be checked against the source.
            Focus topic, Only document, Exam mode quizzes and Study mode schedules are all designed
            around how students actually prepare for classes and exams.
          </p>
        </div>
      </motion.div>
    </div>
  );
}
