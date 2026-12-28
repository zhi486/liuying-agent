import Markdown from 'react-markdown';
import styles from './MarkdownAnswer.module.css';

export default function MarkdownAnswer({ text }: { text: string }) {
  return (
    <div className={styles.answer}>
      <Markdown
        skipHtml
        components={{
          img: ({ alt }) => <>{alt}</>,
          a: ({ children }) => <>{children}</>,
        }}
      >
        {text}
      </Markdown>
    </div>
  );
}
