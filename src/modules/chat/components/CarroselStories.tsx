import image1 from "./image-1.png";
import styles from './CarroselStories.module.css';

export interface CarroselStoriesProps {
  className?: string;
}

export const CarroselStories = ({
  className,
}: CarroselStoriesProps) => {
  return (
    <div className={`${styles.carroselStories} ${className || ''}`}>
      <div className={styles.storie} />
      
      <div className={styles.div} />
      
      <div className={styles.storie2} />
      
      <div className={styles.storie3} />
      
      <div className={styles.storie4} />
      
      <div className={styles.scroll}>
        <div className={styles.trackIn} />
      </div>
      
      <div className={styles.storie5}>
        <img className={styles.image} alt="Image" src={image1} />
        <div className={styles.textWrapper}>Lana</div>
      </div>
    </div>
  );
};
